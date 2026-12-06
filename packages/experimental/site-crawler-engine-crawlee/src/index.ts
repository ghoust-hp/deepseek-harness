/** Crawlee implementation of the replaceable crawler-engine service. */
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, isAbsolute, join } from 'node:path'
import { Configuration, PlaywrightCrawler } from 'crawlee'
import { load } from 'cheerio'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {
  AiExtraction, AiRuleRequest, AiRuleSample, CrawlerSystemSettings, CrawlerImageJob, CrawlerEngine, CrawlRule, DetailSourceTestRequest, DetailSourceTestResult, EngineArticle, EngineRunRequest, ListSourceTestRequest, ListSourceTestResult, RuleTestRequest, RuleTestResult, SiteRecord, TaskRunId,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { defaultSoftwareDownloadTimeout } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { withinAppSize, yybDownloadInfo } from './app-filters.ts'
import { extractConfiguredDetail } from './detail-source.ts'
import { extractAiDetail, extractAiList } from './ai-extraction.ts'
import { applyImageWatermark, type WatermarkResult } from './watermark.ts'
import { validateApk } from './apk.ts'
import { DownloadLimitError, downloadResource } from './downloader.ts'
import { extractDetailHtml, extractListHtml, extractResourceHtml } from './rule-runner.ts'
import { assertSafeUrl, type UrlPolicy } from './url-policy.ts'

export { downloadResource, type DownloadRequest, type DownloadResult } from './downloader.ts'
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

function isEmptyApiAcknowledgement(body: string): boolean {
  if (!body.trimStart().startsWith('{')) return false
  try {
    const value = JSON.parse(body)
    return value.code === 200 && value.msg === true && Object.keys(value).length === 2
  } catch { return false }
}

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
  const items = found.rows.flatMap((row) => {
    const title = row[titleField]
    const rawUrl = row[urlField]
    if (typeof title !== 'string' || typeof rawUrl !== 'string' || !rawUrl) return []
    return [{ title, url: new URL(rawUrl, baseUrl).href }]
  }).slice(0, 100)
  if (items.length === 0) throw new Error('接口列表中没有有效的标题和详情地址')
  return { items, detected: { arrayPath: found.path, titleField, urlField } }
}

const ruleUrlPolicy: UrlPolicy = {}

function fileNameFor(url: URL): string {
  const raw = basename(decodeURIComponent(url.pathname)) || 'resource'
  const extension = extname(raw).slice(0, 16)
  const stem = raw.slice(0, Math.max(1, raw.length - extension.length)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96)
  const digest = createHash('sha256').update(url.href).digest('hex').slice(0, 12)
  return `${stem}-${digest}${extension}`
}

function resourcePath(template: string, request: EngineRunRequest, kind: string, url: URL, filename = fileNameFor(url)): string {
  return template
    .replaceAll('{siteId}', request.site.id)
    .replaceAll('{runId}', request.run.id)
    .replaceAll('{kind}', kind)
    .replaceAll('{filename}', filename)
}

function downloadSignal(signal: AbortSignal, seconds: number): AbortSignal {
  return seconds === 0 ? signal : AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)])
}

function packageFilename(pkg: string, version: EngineArticle['fields'][string] | undefined, extension: string): string {
  const raw = typeof version === 'string' ? version.trim() : ''
  const normalized = raw.replace(/^v/i, '').replace(/[^a-zA-Z0-9._+-]/g, '_').slice(0, 64)
  return `${pkg.slice(0, 140)}_${normalized ? 'v' + normalized : 'unknown'}.${extension}`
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

class NavigationHttpError extends Error {
  constructor(readonly status: number) { super(`Navigation failed with HTTP ${status}`) }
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
    if (!response.ok || !response.body) throw new NavigationHttpError(response.status)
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
    const contentType = response.headers.get('content-type') ?? ''
    const head = new TextDecoder().decode(bytes.subarray(0, 1024))
    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1]
      ?? /<meta\b[^>]*\bcharset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1]
    let decoder = new TextDecoder()
    if (charset) {
      try {
        decoder = new TextDecoder(charset)
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
      }
    }
    return { html: decoder.decode(bytes), finalUrl: current.href }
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
    const endpoint = new URL(rawUrl)
    const policy = ruleUrlPolicy
    const response = await fetchHtml(endpoint.href, policy, this.config.maxHtmlBytes, signal)
    if (isEmptyApiAcknowledgement(response.html)) return { items: [], detected: { arrayPath: '', titleField: '', urlField: '' } }
    let payload: unknown
    try { payload = JSON.parse(response.html) }
    catch (error) { throw new Error('接口返回的不是有效 JSON', { cause: error }) }
    return detectListSourceJson(payload, response.finalUrl)
  }

  async testDetailSource(request: DetailSourceTestRequest): Promise<DetailSourceTestResult> {
    const page = await this.loadHtml(request.url, request.rule, request.site)
    return { fields: extractConfiguredDetail(request.rule, { body: page.html, url: page.finalUrl }, request.rule.aiExtraction) }
  }

  /** @param site - configured site. @param draft - rule inputs. @param settings - request limits. @param signal - cancellation. @param firstPageOnly - sample the first page without navigating pagination. @returns real page samples. */
  async sampleAiRule(site: SiteRecord, draft: AiRuleRequest['draft'], settings: CrawlerSystemSettings, signal: AbortSignal, firstPageOnly = false): Promise<readonly AiRuleSample[]> {
    const samples: AiRuleSample[] = []
    const count = draft.kind === 'detail' || firstPageOnly ? 1 : 2
    const timeout = settings.requestTimeoutSeconds
    const interval = settings.requestIntervalSeconds
    if (draft.kind === 'click') {
      const url = new URL(draft.url, site.baseUrl).href
      if (draft.firstPageUrl) {
        const first = await this.loadHtml(draft.firstPageUrl, { mode: 'http' }, site, signal, timeout, interval)
        samples.push({ body: first.html, url: first.finalUrl, page: 1 })
        if (firstPageOnly) return samples
        const second = await this.loadClickList(url, draft.nextPageSelector, 2, site, signal, timeout, interval)
        return [...samples, { body: second.html, url: second.finalUrl, page: 2 }]
      }
      const loaded = await this.loadClickList(url, draft.nextPageSelector, count, site, signal, timeout, interval, first => {
        samples.push({ body: first.html, url: first.finalUrl })
      })
      return [...samples, { body: loaded.html, url: loaded.finalUrl }]
    }
    for (let page = 1; samples.length < count; page += 1) {
      const template = page === 1 && 'firstPageUrl' in draft && draft.firstPageUrl ? draft.firstPageUrl : draft.url
      const url = new URL(template.replaceAll('{page}', String(page)), site.baseUrl).href
      const pageSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout * 1000)])
      const loaded = await this.loadHtml(url, { mode: 'http' }, site, pageSignal, timeout, interval)
      if (page === 1 && draft.kind === 'api' && !draft.firstPageUrl && isEmptyApiAcknowledgement(loaded.html)) continue
      samples.push({ body: loaded.html, url: loaded.finalUrl, ...('firstPageUrl' in draft && draft.firstPageUrl ? { page } : {}) })
    }
    return samples
  }

  /** @param extraction - validated recipe. @param sample - downloaded document. @returns the fields used by collection. */
  extractAiRule(extraction: AiExtraction, sample: AiRuleSample) {
    return extraction.kind === 'detail' ? extractAiDetail(extraction, sample) : extractAiList(extraction, sample)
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

  private async watermark(path: string, logo: string, position: NonNullable<SiteRecord['watermarkPosition']>, signal: AbortSignal): Promise<WatermarkResult> {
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
    const policy = ruleUrlPolicy
    const timeoutSeconds = request.requestTimeoutSeconds ?? this.config.navigationTimeoutSeconds
    const requestSignal = (seconds = timeoutSeconds) => downloadSignal(controller.signal, seconds)
    const assetRoot = request.task.storageRoot || this.config.assetRoot
    if (!isAbsolute(assetRoot)) throw new Error('采集存放地点必须是绝对路径')
    try {
      let previousLinks = new Set<string>()
      for (let page = request.task.startPage; page <= request.task.endPage; page += 1) {
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Crawler run was cancelled')
        const template = page === 1 && request.rule.list.firstPageUrl ? request.rule.list.firstPageUrl : request.rule.list.urlTemplate
        const listUrl = new URL(template.replaceAll('{page}', String(page)), request.site.baseUrl).href
        const extraction = request.rule.aiExtraction
        const automatedList = extraction && extraction.kind !== 'detail' ? extraction : undefined
        const generatedRule = !request.extractListWithPython && !automatedList && request.rule.list.itemSelector === '__list_rule__'
        const nextPageSelector = request.rule.list.nextPageSelector
        const listPage = page === 1 && request.rule.list.firstPageUrl
          ? await this.loadHtml(listUrl, { mode: 'http' }, request.site, controller.signal, timeoutSeconds, request.requestIntervalSeconds)
          : generatedRule ? null : nextPageSelector
          ? await this.loadClickList(listUrl, nextPageSelector, page, request.site, controller.signal, timeoutSeconds, request.requestIntervalSeconds)
          : await this.loadHtml(listUrl, request.rule, request.site, controller.signal, timeoutSeconds, request.requestIntervalSeconds)
        const listSample = listPage && { body: listPage.html, url: listPage.finalUrl, ...(request.rule.list.firstPageUrl ? { page } : {}) }
        if ((request.rule.list.pagination === 'api' || automatedList?.kind === 'json') && listSample && isEmptyApiAcknowledgement(listSample.body)) continue
        const items = request.extractListWithPython && listSample
          ? (await request.extractListWithPython(listSample)).map(item => ({ title: item.title, link: item.url }))
          : automatedList && listSample
            ? extractAiList(automatedList, listSample).map(item => ({ title: item.title, link: item.url }))
            : generatedRule
              ? (await this.loadApiList(listUrl, request, requestSignal)).items.map(item => ({ title: item.title, link: item.url }))
              : extractListHtml(listPage!.html, request.rule)
        if (!items.length && generatedRule && request.rule.list.pagination === 'api') continue
        if (items.length === 0) throw new Error(`List rule extracted no items from page ${page}`)
        if (automatedList || request.extractListWithPython) {
          const links = new Set(items.flatMap(item => typeof item.link === 'string' ? [item.link] : []))
          if (![...links].some(link => !previousLinks.has(link))) throw new Error(`第 ${page} 页没有新增详情链接，请检查分页规则`)
          previousLinks = links
        }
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
              let collected
              try {
                collected = await this.collectDetail(request, sourceUrl, item, controller.signal, timeoutSeconds, assetRoot)
              } catch (error) {
                if (controller.signal.aborted) throw error
                await request.onArticleFailure({
                  sourceUrl,
                  title: typeof item.title === 'string' && item.title ? item.title : sourceUrl,
                  error: error instanceof Error ? error.message : String(error),
                })
                await request.onProgress(0, 1, 0)
                continue
              } finally {
                this.activeDetailSlots -= 1
                this.wakeDetails()
              }
              if ('reason' in collected) {
                await request.onArticleFiltered?.(sourceUrl, collected.article, collected.reason)
                await request.onProgress(0, 1, 1)
                continue
              }
              if ('failure' in collected) {
                await request.onArticleFailure(collected.failure)
                await request.onProgress(0, 1, 0)
                continue
              }
              let downloadStatus: 'done' | undefined = collected.article.downloadStatus
              const taskLimit = request.task.maxSizeMb == null ? Infinity : Math.floor(request.task.maxSizeMb * 1024 ** 2)
              let processingPackage = false
              try {
                const downloadedTargets = new Set<string>()
                for (const resource of collected.resources) {
                  if (resource.kind === 'image') continue
                  processingPackage = resource.kind === 'apk' || resource.kind === 'xapk'
                  const resourceUrl = await assertSafeUrl(new URL(resource.url, collected.finalUrl).href, policy)
                  const targetKey = `${resource.kind}:${resourceUrl.href}`
                  if (downloadedTargets.has(targetKey)) continue
                  downloadedTargets.add(targetKey)
                  const pkg = collected.article.fields.apkpgname
                  const filename = processingPackage && typeof pkg === 'string' && /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/i.test(pkg.trim())
                    ? packageFilename(pkg.trim(), collected.article.fields.version, resource.kind) : fileNameFor(resourceUrl)
                  const relativePath = resourcePath(resource.pathTemplate, request, resource.kind, resourceUrl, filename)
                  if (processingPackage && taskLimit === 0) throw new DownloadLimitError()
                  const downloaded = await downloadResource({
                    url: resourceUrl.href, assetRoot, relativePath, reuseIdentical: processingPackage,
                    maxBytes: processingPackage ? Math.min(taskLimit, this.config.maxDownloadBytes) : this.config.maxDownloadBytes, signal: requestSignal(processingPackage ? request.softwareDownloadTimeoutSeconds ?? defaultSoftwareDownloadTimeout : timeoutSeconds), policy,
                  })
                  await request.onResource({
                    kind: resource.kind, sourceUrl: resource.kind === 'apk' || resource.kind === 'xapk' ? resourceUrl.href : downloaded.finalUrl, detailUrl: sourceUrl, relativePath,
                    storageRoot: assetRoot,
                    sizeBytes: downloaded.sizeBytes, sha256: downloaded.sha256,
                  })
                  if (processingPackage) downloadStatus = 'done'
                }
              } catch (error) {
                controller.signal.throwIfAborted()
                if (processingPackage && error instanceof DownloadLimitError && taskLimit <= this.config.maxDownloadBytes) {
                  const { content, photos, ...basic } = collected.article.fields
                  await request.onArticleFiltered?.(sourceUrl, { sourceUrl, title: collected.article.title, fields: basic, images: [] }, `APK 实际大小超过 ${request.task.maxSizeMb} MB`)
                  await request.onProgress(0, 1, 1)
                  continue
                }
                await request.onArticleFailure({ ...collected.article, error: error instanceof Error ? error.message : String(error),
                  downloadStatus: processingPackage ? 'failed' : downloadStatus })
                await request.onProgress(0, 1, 0)
                continue
              }
              await request.onArticle({ ...collected.article, ...(downloadStatus === 'done' ? { downloadStatus } : {}) })
              await request.onProgress(0, 1, 0)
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

  private async matchYyb(pkg: string, signal: AbortSignal, timeout: number, interval?: number) {
    const host = 'sj.qq.com'
    await this.throttle(host, signal, interval)
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeout * 1000)])
    const mobileFetch: typeof fetch = (url, init) => fetch(url, { ...init, headers: {
      'user-agent': 'Mozilla/5.0 (Linux; Android 8.0.0; SM-G955U Build/R16NW) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
    } })
    try {
      const response = await fetchHtml(`https://${host}/appdetail/${encodeURIComponent(pkg)}`, { allowedHosts: [host] }, this.config.maxHtmlBytes, deadline, mobileFetch)
      return yybDownloadInfo(response.html, pkg)
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof NavigationHttpError && (error.status === 404 || error.status === 410)) return null
      throw new Error(`应用宝匹配失败（${pkg}）：${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }

  private async collectDetail(request: EngineRunRequest, sourceUrl: string, item: EngineArticle['fields'], signal: AbortSignal, timeoutSeconds: number, assetRoot: string) {
    const detailExtraction = request.detailAiExtraction
    const detailPage = await this.loadHtml(sourceUrl, detailExtraction || request.extractDetailWithPython ? { mode: 'http' } : request.rule, request.site, signal, timeoutSeconds, request.requestIntervalSeconds)
    const detailSample = { body: detailPage.html, url: detailPage.finalUrl }
    const extractedFields = request.extractDetailWithPython
      ? await request.extractDetailWithPython(detailSample)
      : extractConfiguredDetail(request.rule, detailSample, detailExtraction)
    const { title: listTitle, ...listFields } = item
    const fields: Record<string, string | readonly string[]> = { ...listFields, ...extractedFields }
    if (!fields.downloadUrl && fields.yybDownloadUrl) fields.downloadUrl = fields.yybDownloadUrl
    delete fields.yybDownloadUrl
    delete fields.link
    delete fields.contenturl
    const detail = request.rule.detail
    const resourceRule = request.task.matchYyb ? { ...request.rule, detail: {
      ...detail, resources: detail.resources.filter(resource => resource.kind !== 'apk' && resource.kind !== 'xapk'),
    } } : request.rule
    const resources = extractResourceHtml(detailPage.html, resourceRule)
    const packageResource = resources.find(resource => resource.kind === 'apk' || resource.kind === 'xapk')
    if (!request.task.matchYyb && packageResource) fields.downloadUrl = new URL(packageResource.url, detailPage.finalUrl).href
    const basicArticle = () => {
      const { content, photos, ...basic } = fields
      return { sourceUrl, title: typeof fields.title === 'string' && fields.title ? fields.title : sourceUrl, fields: basic, images: [] }
    }
    const filtered = (reason: string) => ({ reason, article: basicArticle() })
    const failure = (error: unknown, downloading: boolean) => ({ failure: { ...basicArticle(), error: error instanceof Error ? error.message : String(error),
      ...(downloading ? { downloadStatus: 'failed' as const } : {}) } })
    if (request.task.maxSizeMb != null && !withinAppSize(fields.filesize, fields.byteType, request.task.maxSizeMb)) {
      const known = withinAppSize(fields.filesize, fields.byteType, Infinity)
      return filtered(known ? `软件大小超过 ${request.task.maxSizeMb} MB` : '软件大小或单位无法识别')
    }
    let apkVersion: EngineArticle['fields'][string] | undefined = fields.version
    if (request.task.matchYyb) {
      const pkg = typeof fields.apkpgname === 'string' ? fields.apkpgname.trim() : ''
      if (!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/i.test(pkg)) return filtered('包名缺失或格式无效')
      let url
      try {
        url = await this.matchYyb(pkg, signal, timeoutSeconds, request.requestIntervalSeconds)
      } catch (error) {
        signal.throwIfAborted()
        return failure(error, false)
      }
      if (!url) return filtered('应用宝未匹配到下载地址')
      fields.downloadUrl = url.url
      if (typeof apkVersion !== 'string' || !apkVersion.trim()) apkVersion = url.version
    }
    const normalizeImageUrl = (target: string): URL | null => {
      const url = URL.parse(target.trim(), detailPage.finalUrl)
      if (!target.trim() || !url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null
      url.hash = ''
      return url
    }
    const localizableBody = typeof fields.content === 'string' ? fields.content : ''
    const document = load(localizableBody, null, false)
    let bodyChanged = false
    const contentImages = document('img').toArray().flatMap((element) => {
      const image = document(element)
      const lazy = image.attr('data-src')
      const attribute = lazy && normalizeImageUrl(lazy) ? 'data-src' : 'src'
      const target = image.attr(attribute)
      const url = target && normalizeImageUrl(target)
      if (!url) return []
      if (target !== url.href) {
        image.attr(attribute, url.href)
        bodyChanged = true
      }
      return [url.href]
    })
    if (bodyChanged) fields.content = document.html()
    const rawPhotos = fields.photos
    const photoTargets = typeof rawPhotos === 'string' ? rawPhotos.split(',') : rawPhotos ?? []
    const photos = [...new Set(photoTargets.flatMap((target) => {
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
      : typeof listTitle === 'string' && listTitle ? listTitle : detailPage.finalUrl
    if (request.task.matchYyb && typeof fields.downloadUrl === 'string' && typeof fields.apkpgname === 'string') {
      let saved
      try {
        saved = await this.downloadMatchedApk(request, sourceUrl, fields.apkpgname.trim(), apkVersion, fields.downloadUrl, assetRoot, signal, request.softwareDownloadTimeoutSeconds ?? defaultSoftwareDownloadTimeout)
      } catch (error) {
        signal.throwIfAborted()
        return failure(error, true)
      }
      if (!saved) return filtered(`APK 实际大小超过 ${request.task.maxSizeMb} MB`)
    }
    return { article: { sourceUrl, title, fields, ...(request.task.matchYyb ? { downloadStatus: 'done' as const } : {}), images: [...images.values()] }, resources, finalUrl: detailPage.finalUrl }
  }

  private async downloadMatchedApk(request: EngineRunRequest, detailUrl: string, pkg: string, version: EngineArticle['fields'][string] | undefined, url: string, assetRoot: string, signal: AbortSignal, timeout: number) {
    const relativePath = `${safeDirectoryName(request.site.name)}/apk/${packageFilename(pkg, version, 'apk')}`
    const taskLimit = request.task.maxSizeMb == null ? Infinity : Math.floor(request.task.maxSizeMb * 1024 ** 2)
    const maxBytes = Math.min(taskLimit, this.config.maxDownloadBytes)
    if (!maxBytes) return false
    const target = new URL(url)
    if (target.hostname === 'imtt.dd.qq.com' || target.hostname === 'imtt2.dd.qq.com') target.protocol = 'https:'
    try {
      const file = await downloadResource({
        url: target.href, assetRoot, relativePath, maxBytes, reuseIdentical: true, validate: validateApk,
        signal: downloadSignal(signal, timeout),
        policy: { allowedHosts: [target.hostname, 'imtt.dd.qq.com', 'imtt2.dd.qq.com', 'pp.myapp.com'], cdnDomains: ['tcdnos.com', 'rdt.tfogc.com'] },
      })
      await request.onResource({ kind: 'apk', sourceUrl: url, detailUrl, relativePath, storageRoot: assetRoot, sizeBytes: file.sizeBytes, sha256: file.sha256 })
      return true
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof DownloadLimitError && taskLimit <= this.config.maxDownloadBytes) return false
      throw new Error(`应用宝 APK 下载失败（${pkg}）：${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }

  /** Download one queued image using the site's URL checks. */
  async downloadImage(job: CrawlerImageJob, site: SiteRecord, detailUrl: string, signal: AbortSignal) {
    const policy = ruleUrlPolicy
    let watermarked = false
    const downloaded = await downloadResource({
      url: job.url, assetRoot: job.storageRoot, relativePath: job.relativePath, signal,
      maxBytes: this.config.maxDownloadBytes,
      ...(site.watermarkDataUrl ? {
        transform: async (path: string) => {
          const result = await this.watermark(path, site.watermarkDataUrl!, site.watermarkPosition ?? 'br', signal)
          watermarked = result.applied
          return result.data
        },
      } : {}),
      policy,
    })
    return {
      kind: 'image' as const, watermarked, sourceUrl: job.url, detailUrl, storageRoot: job.storageRoot,
      relativePath: job.relativePath, sizeBytes: downloaded.sizeBytes, sha256: downloaded.sha256,
    }
  }

  async pause(runId: TaskRunId): Promise<void> { this.controllers.get(runId)?.abort('paused') }
  async cancel(runId: TaskRunId): Promise<void> { this.controllers.get(runId)?.abort('cancelled') }

  private async loadApiList(url: string, request: EngineRunRequest, signal: () => AbortSignal): Promise<ListSourceTestResult> {
    await this.throttle(request.site.id, request.signal, request.requestIntervalSeconds)
    return this.testListSource({ site: request.site, type: request.rule.mode === 'browser' ? 'click' : 'api', url, page: request.task.startPage }, signal())
  }

  private async loadHtml(rawUrl: string, rule: Pick<CrawlRule, 'mode' | 'interaction'>, site: SiteRecord, signal?: AbortSignal, timeoutSeconds = this.config.navigationTimeoutSeconds, requestIntervalSeconds = 60 / this.config.maxRequestsPerMinute): Promise<LoadedHtml> {
    const policy = ruleUrlPolicy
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

  private async loadClickList(rawUrl: string, selector: string, page: number, site: SiteRecord, signal: AbortSignal | undefined, timeoutSeconds: number, requestIntervalSeconds = 60 / this.config.maxRequestsPerMinute, onFirstPage?: (page: LoadedHtml) => void): Promise<LoadedHtml> {
    const deadline = AbortSignal.timeout(timeoutSeconds * 1000)
    const pageSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
    await this.throttle(site.id, pageSignal, requestIntervalSeconds)
    return this.loadBrowser(rawUrl, {}, site, pageSignal, timeoutSeconds, requestIntervalSeconds, { selector, page, onFirstPage })
  }

  private async loadBrowser(rawUrl: string, rule: Pick<CrawlRule, 'interaction'>, site: SiteRecord, signal: AbortSignal | undefined, timeoutSeconds: number, requestIntervalSeconds: number, pagination?: { selector: string; page: number; onFirstPage?: ((page: LoadedHtml) => void) | undefined }): Promise<LoadedHtml> {
    const policy = ruleUrlPolicy
    const safeUrl = await assertSafeUrl(rawUrl, policy)
    signal?.throwIfAborted()
    let result: LoadedHtml | undefined
    let failure: Error | undefined
    // Crawlee can read existing files even when it writes state only in memory.
    const storagePath = await mkdtemp(join(tmpdir(), 'dsh-crawler-browser-'))
    await using storage = {
      path: storagePath,
      [Symbol.asyncDispose]: () => rm(storagePath, { recursive: true, force: true }),
    }
    const config = new Configuration({
      purgeOnStart: false,
      storageClientOptions: { localDataDirectory: storage.path, persistStorage: false, writeMetadata: false },
    })
    const crawler = new PlaywrightCrawler({
      maxConcurrency: 1,
      ...(requestIntervalSeconds === -1 ? {} : { maxRequestsPerMinute: Math.floor(60 / requestIntervalSeconds) }),
      maxRequestRetries: this.config.maxRequestRetries,
      maxRequestsPerCrawl: 1,
      navigationTimeoutSecs: timeoutSeconds,
      failedRequestHandler: (_context, error) => { failure = error },
      preNavigationHooks: [async ({ page }, gotoOptions) => {
        if (pagination) gotoOptions.waitUntil = 'domcontentloaded'
        const abort = (): void => { void page.close() }
        signal?.addEventListener('abort', abort, { once: true })
        page.once('close', () => { signal?.removeEventListener('abort', abort) })
        await page.route('**/*', async (route) => {
          const request = route.request()
          if (pagination && ['image', 'media', 'font'].includes(request.resourceType())) {
            await route.abort()
            return
          }
          const target = request.url()
          if (target.startsWith('data:') || target.startsWith('blob:')) { await route.continue(); return }
          try { await assertSafeUrl(target, policy); await route.continue() } catch { await route.abort('blockedbyclient') }
        })
      }],
      requestHandler: async ({ page }) => {
        if (signal?.aborted) throw signal.reason ?? new Error('Crawler run was cancelled')
        if (rule.interaction?.waitForSelector) await page.waitForSelector(rule.interaction.waitForSelector)
        const capture = async (): Promise<LoadedHtml> => {
          const finalUrl = (await assertSafeUrl(page.url(), policy)).href
          const html = await page.content()
          if (new TextEncoder().encode(html).byteLength > this.config.maxHtmlBytes) throw new Error('HTML response exceeds the configured size limit')
          return { html, finalUrl, engine: 'browser' }
        }
        if (pagination && pagination.page > 1 && pagination.onFirstPage) pagination.onFirstPage(await capture())
        if (pagination) for (let index = 1; index < pagination.page; index += 1) {
          await this.throttle(site.id, signal, requestIntervalSeconds)
          const previous = (await page.locator('body').innerText()).trim()
          await page.locator(pagination.selector).filter({ visible: true }).first().click({ timeout: timeoutSeconds * 1000 })
          await page.waitForLoadState('domcontentloaded', { timeout: timeoutSeconds * 1000 })
          await page.waitForFunction(value => {
            const current = document.body?.innerText.trim()
            return Boolean(current && current !== value)
          }, previous, { timeout: timeoutSeconds * 1000 })
        }
        result = await capture()
      },
    }, config)
    await crawler.run([safeUrl.href])
    signal?.throwIfAborted()
    if (!result) throw failure ?? new Error('浏览器未获取到页面内容')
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
