/** Crawlee implementation of the replaceable crawler-engine service. */
import { createHash } from 'node:crypto'
import { basename, extname, isAbsolute } from 'node:path'
import { PlaywrightCrawler } from 'crawlee'
import { load } from 'cheerio'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {
  CrawlerImageJob, CrawlerEngine, CrawlRule, DetailSourceTestRequest, DetailSourceTestResult, EngineRunRequest, ListSourceTestRequest, ListSourceTestResult, RuleTestRequest, RuleTestResult, SiteRecord, TaskRunId,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { applyImageWatermark } from './watermark.ts'
import { downloadResource } from './downloader.ts'
import { extractFixedDetailHtml } from './detail-source.ts'
import { extractDetailHtml, extractListHtml, extractResourceHtml } from './rule-runner.ts'
import { assertSafeUrl, type UrlPolicy } from './url-policy.ts'

export { downloadResource, type DownloadRequest, type DownloadResult } from './downloader.ts'
export { extractFixedDetailHtml } from './detail-source.ts'
export { extractDetailHtml, extractListHtml, extractResourceHtml } from './rule-runner.ts'
export { assertSafeUrl, resolveAssetPath, UrlPolicyError, type UrlPolicy } from './url-policy.ts'
export const name = 'site-crawler-engine-crawlee'
export const inject: readonly string[] = []

export interface CrawleeEngineConfig {
  readonly assetRoot: string
  readonly maxRequestsPerMinute: number
  readonly maxRequestRetries: number
  readonly navigationTimeoutSeconds: number
  readonly maxHtmlBytes: number
  readonly maxDownloadBytes: number
}
export type Config = CrawleeEngineConfig
export const Config: z<Config> = z.object({
  assetRoot: z.string().required(),
  maxRequestsPerMinute: z.number().step(1).min(1).max(600).default(30),
  maxRequestRetries: z.number().step(1).min(0).max(10).default(2),
  navigationTimeoutSeconds: z.number().step(1).min(1).max(300).default(30),
  maxHtmlBytes: z.number().step(1).min(1024).max(50 * 1024 * 1024).default(5 * 1024 * 1024),
  maxDownloadBytes: z.number().step(1).min(1024).max(5 * 1024 * 1024 * 1024).default(512 * 1024 * 1024),
})

interface LoadedHtml { readonly html: string; readonly finalUrl: string; readonly engine: 'http' | 'browser' }

const TITLE_FIELDS = ['fullname', 'title', 'name'] as const
const URL_FIELDS = ['url', 'href', 'link', 'detailUrl', 'detail_url'] as const

function firstRecordArray(value: unknown, path = ''): { path: string; rows: Record<string, unknown>[] } | undefined {
  if (Array.isArray(value) && value.every(row => typeof row === 'object' && row !== null && !Array.isArray(row))) {
    return { path, rows: value as Record<string, unknown>[] }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  for (const [key, child] of Object.entries(value)) {
    const found = firstRecordArray(child, path ? `${path}.${key}` : key)
    if (found && found.rows.length > 0) return found
  }
  return undefined
}

/** Detect the first list plus conventional title and URL fields in one JSON response. */
export function detectListSourceJson(value: unknown, baseUrl: string): ListSourceTestResult {
  const found = firstRecordArray(value)
  if (!found || found.rows.length === 0) throw new Error('接口响应中没有找到列表数据')
  const sample = found.rows[0]!
  const titleField = TITLE_FIELDS.find(field => typeof sample[field] === 'string')
  const urlField = URL_FIELDS.find(field => typeof sample[field] === 'string')
  if (!titleField || !urlField) throw new Error('无法自动识别标题或详情地址字段')
  const items = found.rows.flatMap(row => {
    const title = row[titleField]
    const rawUrl = row[urlField]
    if (typeof title !== 'string' || typeof rawUrl !== 'string' || !rawUrl) return []
    return [{ title, url: new URL(rawUrl, baseUrl).href }]
  }).slice(0, 100)
  if (items.length === 0) throw new Error('接口列表中没有有效的标题和详情地址')
  return { items, detected: { arrayPath: found.path, titleField, urlField } }
}

function policyFor(site: SiteRecord): UrlPolicy {
  const baseHost = new URL(site.baseUrl).hostname
  return { allowedHosts: [...new Set([baseHost, ...site.allowedHosts].map(host => host.toLowerCase()))] }
}

function fileNameFor(url: URL): string {
  const raw = basename(decodeURIComponent(url.pathname)) || 'resource'
  const extension = extname(raw).slice(0, 16)
  const stem = raw.slice(0, Math.max(1, raw.length - extension.length)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96)
  const digest = createHash('sha256').update(url.href).digest('hex').slice(0, 12)
  return `${stem}-${digest}${extension}`
}

function resourcePath(template: string, request: EngineRunRequest, kind: string, url: URL): string {
  return template
    .replaceAll('{siteId}', request.site.id)
    .replaceAll('{runId}', request.run.id)
    .replaceAll('{kind}', kind)
    .replaceAll('{filename}', fileNameFor(url))
}

function safeDirectoryName(value: string): string {
  const cleaned = value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').slice(0, 120)
  if (!cleaned) return 'site'
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned) ? `_${cleaned}` : cleaned
}

function imagePath(siteName: string, url: URL, date: Date): string {
  const year = String(date.getFullYear())
  const monthDay = `${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`
  return `${safeDirectoryName(siteName)}/pics/${year}/${monthDay}/${fileNameFor(url)}`
}

/** Read a bounded HTML response while validating each redirect target. */
export async function fetchHtml(
  rawUrl: string,
  policy: UrlPolicy,
  maxBytes: number,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly html: string; readonly finalUrl: string }> {
  let current = await assertSafeUrl(rawUrl, policy)
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetchImpl(current, { redirect: 'manual', ...(signal ? { signal } : {}) })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new Error('Redirect response omitted its location')
      if (redirects === 5) throw new Error('Navigation exceeded the redirect limit')
      current = await assertSafeUrl(new URL(location, current).href, policy)
      continue
    }
    if (!response.ok || !response.body) throw new Error(`Navigation failed with HTTP ${response.status}`)
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > maxBytes) throw new Error('HTML response exceeds the configured size limit')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > maxBytes) {
        await reader.cancel('size limit exceeded')
        throw new Error('HTML response exceeds the configured size limit')
      }
      chunks.push(part.value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    return { html: new TextDecoder().decode(bytes), finalUrl: current.href }
  }
  throw new Error('Navigation exceeded the redirect limit')
}

export class CrawleeEngine implements CrawlerEngine {
  private readonly controllers = new Map<TaskRunId, AbortController>()
  private readonly nextRequestAt = new Map<string, number>()
  private readonly activeDetails = new Set<string>()
  private detailConcurrency = 2
  private activeDetailSlots = 0
  private readonly waitingDetails = new Set<() => void>()
  private watermarkTail = Promise.resolve()
  constructor(private readonly config: CrawleeEngineConfig) {}

  async testRule(request: RuleTestRequest): Promise<RuleTestResult> {
    const listUrl = new URL(request.rule.list.urlTemplate.replace('{page}', String(request.page)), request.site.baseUrl).href
    const list = await this.loadHtml(listUrl, request.rule, request.site)
    const detail = await this.loadHtml(request.rule.detail.sampleUrl, request.rule, request.site)
    const listItems = extractListHtml(list.html, request.rule)
    if (listItems.length === 0) throw new Error('List rule extracted no items')
    return { engine: list.engine === 'browser' || detail.engine === 'browser' ? 'browser' : 'http', listItems, detail: extractDetailHtml(detail.html, request.rule) }
  }

  async testListSource(request: ListSourceTestRequest, signal?: AbortSignal): Promise<ListSourceTestResult> {
    if (request.type !== 'api') throw new Error('点击分页的真实测试尚未接入')
    const rawUrl = request.url.replaceAll('{page}', String(request.page))
    const endpoint = new URL(rawUrl, request.site.baseUrl)
    const policy = { allowedHosts: [...new Set([...request.site.allowedHosts, endpoint.hostname])] }
    const response = await fetchHtml(endpoint.href, policy, this.config.maxHtmlBytes, signal)
    let payload: unknown
    try { payload = JSON.parse(response.html) }
    catch (error) { throw new Error('接口返回的不是有效 JSON', { cause: error }) }
    return detectListSourceJson(payload, request.site.baseUrl)
  }

  async testDetailSource(request: DetailSourceTestRequest): Promise<DetailSourceTestResult> {
    const response = await fetchHtml(request.url, policyFor(request.site), this.config.maxHtmlBytes)
    return { fields: extractFixedDetailHtml(response.html, response.finalUrl) }
  }

  /** Apply a new global limit without interrupting active detail requests. */
  setDetailConcurrency(limit: number): void {
    this.detailConcurrency = limit
    this.wakeDetails()
  }

  private wakeDetails(): void {
    for (const wake of this.waitingDetails) wake()
  }

  private async acquireDetail(signal: AbortSignal): Promise<void> {
    while (this.activeDetailSlots >= this.detailConcurrency) {
      signal.throwIfAborted()
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          this.waitingDetails.delete(wake)
          reject(signal.reason)
        }
        const wake = () => {
          signal.removeEventListener('abort', abort)
          this.waitingDetails.delete(wake)
          resolve()
        }
        this.waitingDetails.add(wake)
        signal.addEventListener('abort', abort, { once: true })
      })
    }
    signal.throwIfAborted()
    this.activeDetailSlots += 1
  }

  private async watermark(path: string, logo: string, position: NonNullable<SiteRecord['watermarkPosition']>, signal: AbortSignal): Promise<Buffer> {
    const previous = this.watermarkTail
    const finished = Promise.withResolvers<void>()
    this.watermarkTail = finished.promise
    await previous
    try {
      signal.throwIfAborted()
      return await applyImageWatermark(path, logo, position)
    } finally {
      finished.resolve()
    }
  }

  async run(request: EngineRunRequest): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(request.run.id, controller)
    const stop = (): void => controller.abort(request.signal.reason)
    request.signal.addEventListener('abort', stop, { once: true })
    const policy = policyFor(request.site)
    const timeoutSeconds = request.requestTimeoutSeconds ?? this.config.navigationTimeoutSeconds
    const requestSignal = () => AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutSeconds * 1000)])
    const assetRoot = request.task.storageRoot || this.config.assetRoot
    if (!isAbsolute(assetRoot)) throw new Error('采集存放地点必须是绝对路径')
    try {
      for (let page = request.task.startPage; page <= request.task.endPage; page += 1) {
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Crawler run was cancelled')
        const listUrl = new URL(request.rule.list.urlTemplate.replace('{page}', String(page)), request.site.baseUrl).href
        const generatedRule = request.rule.list.itemSelector === '__list_rule__'
        const listPage = generatedRule ? null : await this.loadHtml(listUrl, request.rule, request.site, controller.signal, timeoutSeconds, request.requestIntervalSeconds)
        const items = generatedRule
          ? (await this.loadApiList(listUrl, request, requestSignal)).items.map(item => ({ title: item.title, link: item.url }))
          : extractListHtml(listPage!.html, request.rule)
        if (items.length === 0) throw new Error(`List rule extracted no items from page ${page}`)
        await request.onProgress(items.length, 0, 0)
        const pending = items.values()
        const collect = async () => {
          for (const item of pending) {
            if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Crawler run was cancelled')
            const link = item.link
            if (typeof link !== 'string') continue
            const sourceUrl = new URL(link, listPage?.finalUrl ?? listUrl).href
            const key = JSON.stringify([request.site.id, sourceUrl])
            if (this.activeDetails.has(key) || request.shouldSkipArticle(sourceUrl)) {
              await request.onProgress(0, 1, 1)
              continue
            }
            this.activeDetails.add(key)
            try {
              await this.acquireDetail(controller.signal)
              try {
                const detailPage = await this.loadHtml(sourceUrl, request.rule, request.site, controller.signal, timeoutSeconds, request.requestIntervalSeconds)
                const extractedFields = Object.hasOwn(request.rule.detail.fields, 'byteType')
                  ? extractFixedDetailHtml(detailPage.html, detailPage.finalUrl)
                  : extractDetailHtml(detailPage.html, request.rule)
                const fields: Record<string, string | readonly string[]> = { ...extractedFields }
                const content = typeof fields.content === 'string' ? fields.content : ''
                const document = load(content, null, false)
                const contentImages = document('img').toArray().flatMap(element => {
                  const image = document(element)
                  const target = image.attr('src') ?? image.attr('data-src')
                  return target ? [target] : []
                })
                const normalizeImageUrl = (target: string): URL | null => {
                  const url = URL.parse(target.trim(), detailPage.finalUrl)
                  if (!target.trim() || !url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null
                  url.hash = ''
                  return url
                }
                const rawPhotos = fields.photos
                const photoTargets = typeof rawPhotos === 'string' ? rawPhotos.split(',') : rawPhotos ?? []
                const photos = [...new Set(photoTargets.flatMap(target => {
                  const url = normalizeImageUrl(target)
                  return url ? [url.href] : []
                }))]
                if (rawPhotos !== undefined) fields.photos = typeof rawPhotos === 'string' ? photos.join(',') : photos
                if (typeof fields.thumb === 'string') fields.thumb = normalizeImageUrl(fields.thumb)?.href ?? ''
                const imageTargets = [
                  ...(typeof fields.thumb === 'string' && fields.thumb ? [fields.thumb] : []),
                  ...photos,
                  ...contentImages,
                ]
                const resources = extractResourceHtml(detailPage.html, request.rule)
                const images = new Map<string, CrawlerImageJob>()
                const addImage = (target: string, template?: string) => {
                  const url = normalizeImageUrl(target)
                  if (!url || images.has(url.href)) return
                  const relativePath = template ? resourcePath(template, request, 'image', url) : imagePath(request.site.name, url, new Date())
                  images.set(url.href, { url: url.href, storageRoot: assetRoot, relativePath, status: 'pending' })
                }
                for (const target of imageTargets) addImage(target)
                for (const resource of resources) if (resource.kind === 'image') addImage(resource.url, resource.pathTemplate)
                const titleField = fields.title
                const title = typeof titleField === 'string' && titleField
                  ? titleField
                  : typeof item.title === 'string' && item.title ? item.title : detailPage.finalUrl
                await request.onArticle({ sourceUrl, title, fields: { ...fields, ...item }, images: [...images.values()] })
                await request.onProgress(0, 1, 0)
                const downloadedTargets = new Set<string>()
                for (const resource of resources) {
                  if (resource.kind === 'image') continue
                  const resourceUrl = await assertSafeUrl(new URL(resource.url, detailPage.finalUrl).href, policy)
                  const targetKey = `${resource.kind}:${resourceUrl.href}`
                  if (downloadedTargets.has(targetKey)) continue
                  downloadedTargets.add(targetKey)
                  const relativePath = resourcePath(resource.pathTemplate, request, resource.kind, resourceUrl)
                  const downloaded = await downloadResource({
                    url: resourceUrl.href, assetRoot, relativePath,
                    maxBytes: this.config.maxDownloadBytes, signal: requestSignal(), policy,
                  })
                  await request.onResource({
                    kind: resource.kind, sourceUrl: downloaded.finalUrl, detailUrl: detailPage.finalUrl, relativePath,
                    storageRoot: assetRoot,
                    sizeBytes: downloaded.sizeBytes, sha256: downloaded.sha256,
                  })
                }
              } finally {
                this.activeDetailSlots -= 1
                this.wakeDetails()
              }
            } finally {
              this.activeDetails.delete(key)
            }
          }
        }
        const outcomes = await Promise.allSettled(Array.from({ length: Math.min(6, items.length) }, async () => {
          try { await collect() }
          catch (error) { controller.abort(error); throw error }
        }))
        for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason
      }
    } finally {
      request.signal.removeEventListener('abort', stop)
      this.controllers.delete(request.run.id)
    }
  }

  /** Download one queued image using the site's URL checks. */
  async downloadImage(job: CrawlerImageJob, site: SiteRecord, detailUrl: string, signal: AbortSignal) {
    const url = new URL(job.url)
    const policy = policyFor(site)
    const downloaded = await downloadResource({
      url: job.url, assetRoot: job.storageRoot, relativePath: job.relativePath, signal,
      maxBytes: this.config.maxDownloadBytes,
      ...(site.watermarkDataUrl ? {
        transform: (path: string) => this.watermark(path, site.watermarkDataUrl!, site.watermarkPosition ?? 'br', signal),
      } : {}),
      policy: { ...policy, allowedHosts: [...new Set([...policy.allowedHosts, url.hostname])] },
    })
    return {
      kind: 'image' as const, watermarked: Boolean(site.watermarkDataUrl), sourceUrl: job.url, detailUrl, storageRoot: job.storageRoot,
      relativePath: job.relativePath, sizeBytes: downloaded.sizeBytes, sha256: downloaded.sha256,
    }
  }

  async pause(runId: TaskRunId): Promise<void> { this.controllers.get(runId)?.abort('paused') }
  async cancel(runId: TaskRunId): Promise<void> { this.controllers.get(runId)?.abort('cancelled') }

  private async loadApiList(url: string, request: EngineRunRequest, signal: () => AbortSignal): Promise<ListSourceTestResult> {
    await this.throttle(request.site.id, request.signal, request.requestIntervalSeconds)
    return this.testListSource({ site: request.site, type: request.rule.mode === 'browser' ? 'click' : 'api', url, page: request.task.startPage }, signal())
  }

  private async loadHtml(rawUrl: string, rule: CrawlRule, site: SiteRecord, signal?: AbortSignal, timeoutSeconds = this.config.navigationTimeoutSeconds, requestIntervalSeconds = 60 / this.config.maxRequestsPerMinute): Promise<LoadedHtml> {
    const policy = policyFor(site)
    const url = (await assertSafeUrl(rawUrl, policy)).href
    if (rule.mode === 'browser') {
      await this.throttle(site.id, signal, requestIntervalSeconds)
      return this.loadBrowser(url, rule, site, signal, timeoutSeconds, requestIntervalSeconds)
    }
    let lastError: unknown
    for (let attempt = 0; attempt <= this.config.maxRequestRetries; attempt += 1) {
      try {
        await this.throttle(site.id, signal, requestIntervalSeconds)
        const deadline = AbortSignal.timeout(timeoutSeconds * 1000)
        const result = await fetchHtml(url, policy, this.config.maxHtmlBytes, signal ? AbortSignal.any([signal, deadline]) : deadline)
        return { ...result, engine: 'http' }
      } catch (error) {
        lastError = error
        if (signal?.aborted) throw error
      }
    }
    if (rule.mode !== 'auto') throw lastError
    await this.throttle(site.id, signal, requestIntervalSeconds)
    return this.loadBrowser(url, rule, site, signal, timeoutSeconds, requestIntervalSeconds)
  }

  private async loadBrowser(rawUrl: string, rule: CrawlRule, site: SiteRecord, signal: AbortSignal | undefined, timeoutSeconds: number, requestIntervalSeconds: number): Promise<LoadedHtml> {
    const policy = policyFor(site)
    let result: LoadedHtml | undefined
    const crawler = new PlaywrightCrawler({
      maxConcurrency: 1,
      ...(requestIntervalSeconds === -1 ? {} : { maxRequestsPerMinute: Math.floor(60 / requestIntervalSeconds) }),
      maxRequestRetries: this.config.maxRequestRetries,
      maxRequestsPerCrawl: 1,
      navigationTimeoutSecs: timeoutSeconds,
      preNavigationHooks: [async ({ page }) => {
        const abort = (): void => { void page.close() }
        signal?.addEventListener('abort', abort, { once: true })
        page.once('close', () => { signal?.removeEventListener('abort', abort) })
        await page.route('**/*', async route => {
          const target = route.request().url()
          if (target.startsWith('data:') || target.startsWith('blob:')) { await route.continue(); return }
          try { await assertSafeUrl(target, policy); await route.continue() } catch { await route.abort('blockedbyclient') }
        })
      }],
      requestHandler: async ({ page }) => {
        if (signal?.aborted) throw signal.reason ?? new Error('Crawler run was cancelled')
        if (rule.interaction?.waitForSelector) await page.waitForSelector(rule.interaction.waitForSelector)
        const finalUrl = (await assertSafeUrl(page.url(), policy)).href
        const html = await page.content()
        if (new TextEncoder().encode(html).byteLength > this.config.maxHtmlBytes) throw new Error('HTML response exceeds the configured size limit')
        result = { html, finalUrl, engine: 'browser' }
      },
    })
    await crawler.run([rawUrl])
    if (!result) throw new Error('Browser navigation produced no document')
    return result
  }

  private async throttle(siteId: string, signal?: AbortSignal, requestIntervalSeconds = 60 / this.config.maxRequestsPerMinute): Promise<void> {
    if (signal?.aborted) throw signal.reason ?? new Error('Crawler run was cancelled')
    if (requestIntervalSeconds === -1) return
    const interval = Math.ceil(requestIntervalSeconds * 1000)
    const now = Date.now()
    const startAt = Math.max(now, this.nextRequestAt.get(siteId) ?? 0)
    this.nextRequestAt.set(siteId, startAt + interval)
    const waitMs = startAt - now
    if (waitMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, waitMs)
        const abort = (): void => { clearTimeout(timer); reject(signal?.reason ?? new Error('Crawler run was cancelled')) }
        signal?.addEventListener('abort', abort, { once: true })
      })
    }
  }
}

/** Register the Crawlee provider behind the shared engine service. */
export function apply(ctx: Context, config: Config): void {
  ctx.provide('crawlerEngine', new CrawleeEngine(config))
}
