/** Host-owned task supervision over durable state and a replaceable engine. */
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { availableParallelism } from 'node:os'
import { constants } from 'node:fs'
import { open, realpath, unlink } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  articleCollectionReadiness,
  ArticleId,
  canSynchronizeArticle,
  resolveCrawlerConcurrency,
  ResourceId,
  SyncTaskId,
  TaskRunId,
  type AiRuleRequest,
  type AiRuleResult,
  type AiRuleSample,
  type ArticlePage,
  type ArticleRecord,
  type CrawlerImageJob,
  type CrawlerEngine,
  type EngineRunRequest,
  type PythonRuleRunRequest,
  type PythonRuleRunResult,
  type ResourceRecord,
  type RuleTestRequest,
  type RuleTestResult,
  type SiteCrawlerHost,
  type TaskId,
  type TaskRecord,
  type TaskRunRecord,
  type SyncTaskRecord,
  type SiteCrawlerFtp,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import { openNativePath } from '@deepseek-ai/dsh-native-command'
import { validateRewriteHtml } from './rewrite.ts'
import { RepositoryError } from './errors.ts'
import { inferListSample, aiRulePrompt, exportAiPython, parseAiExtraction, verifyAiExtraction } from './ai-rule.ts'
import { parsePythonDetail, parsePythonList, runPythonRule } from './python-rule-runner.ts'
import { SiteCrawlerRepository } from './repository.ts'
import { MysqlSyncService } from './mysql-sync.ts'
import { localizeArticleImages } from './article-images.ts'

interface ActiveRun {
  readonly runId: TaskRunId
  readonly completion: Promise<void>
  readonly controller: AbortController
  intent: 'run' | 'pause' | 'cancel'
}

interface TaskResultStats {
  readonly collected: number
  readonly failedContent: number
  readonly imagesDone: number
  readonly imagesFailed: number
  readonly imagesPending: number
}

/** Select the final task status from content and image outcomes. */
export function taskOutcomeFromStats(stats: TaskResultStats, filtered = 0): { status: 'completed' | 'partial' | 'failed'; detail: string } {
  const failures = stats.failedContent + stats.imagesFailed + stats.imagesPending
  if (failures === 0) {
    return stats.collected > 0 || stats.imagesDone > 0 || filtered > 0
      ? { status: 'completed', detail: '' }
      : { status: 'failed', detail: '任务没有采集到任何数据' }
  }
  const detail = `${stats.failedContent} 条正文采集失败，${stats.imagesFailed} 张图片处理失败${stats.imagesPending ? `，${stats.imagesPending} 张图片未完成` : ''}`
  return stats.collected > 0 || stats.imagesDone > 0
    ? { status: 'partial', detail }
    : { status: 'failed', detail }
}

/** Coordinates lifecycle commands while the repository remains the data owner. */
export class SiteCrawlerService implements SiteCrawlerHost {
  private readonly active = new Map<TaskId, ActiveRun>()
  private readonly starting = new Set<TaskId>()
  private resourceDeletion = Promise.resolve()
  private readonly imageController = new AbortController()
  private readonly imageDownloads = new Map<string, Promise<void>>()
  private readonly automaticConcurrency = resolveCrawlerConcurrency(availableParallelism())
  private clearingData = false
  private pendingDataOperations = 0
  private readonly generationController = new AbortController()
  private readonly ruleSamples = new Map<string, readonly AiRuleSample[]>()
  private readonly activeRuleBuilds = new Set<Promise<AiRuleResult>>()
  private readonly activeRewrites = new Map<ArticleId, Promise<unknown>>()
  private readonly activeSync = new Map<SyncTaskId, Promise<void>>()
  private readonly mysqlSync: MysqlSyncService

  constructor(
    private readonly repository: SiteCrawlerRepository,
    private readonly engine: CrawlerEngine,
    private readonly subprocess: SubprocessRuntime,
    private readonly sandbox: SandboxProvider,
    private readonly generateArticleRewrite: (prompt: string, signal: AbortSignal) => Promise<string>,
    private readonly generateRuleRecipe = generateArticleRewrite,
    private readonly ruleBuildTimeoutSeconds = 60,
    private readonly getFtp: () => SiteCrawlerFtp = () => { throw new Error('FTP 服务未配置') },
  ) {
    this.mysqlSync = new MysqlSyncService(repository, (destination, resource, preserveFilename) => this.getFtp().uploadApk(destination, resource, preserveFilename))
    this.engine.setDetailConcurrency(repository.getSystemSettings().detailConcurrency || this.automaticConcurrency.detail)
  }

  retryTaskImages: SiteCrawlerHost['retryTaskImages'] = id => this.withDataOperation(async () => {
    await this.resetFailedImages(id)
    this.resumeImages()
  })

  private async resetFailedImages(id: TaskId): Promise<void> {
    for (const article of this.repository.listArticles()) {
      if (article.taskId !== id || !article.images?.some(image => image.status === 'failed')) continue
      await this.repository.updateArticleImages(article.id, current => ({
        ...current, images: current.images?.map(image => image.status === 'failed' ? { ...image, status: 'pending', error: undefined } : image),
      }))
    }
  }

  /** Resume persisted downloads on startup and after committing new articles. */
  resumeImages(): void {
    if (this.imageController.signal.aborted || this.clearingData) return
    const limit = this.repository.getSystemSettings().imageConcurrency || this.automaticConcurrency.images
    if (this.imageDownloads.size >= limit) return
    for (const [article, image] of this.repository.pendingImages()) {
      const jobKey = JSON.stringify([article.id, image.url])
      if (this.imageDownloads.has(jobKey)) continue
      const download = this.downloadQueuedImage(article, image).then(
        () => {
          this.imageDownloads.delete(jobKey)
          this.resumeImages()
        },
        (error) => {
          this.imageDownloads.delete(jobKey)
          console.error('采集图片队列停止', error)
        },
      )
      this.imageDownloads.set(jobKey, download)
      if (this.imageDownloads.size >= limit) return
    }
  }

  private async downloadQueuedImage(article: ArticleRecord, image: CrawlerImageJob): Promise<void> {
    const stop = this.imageController.signal
    let result: CrawlerImageJob
    try {
      const site = this.repository.site(article.siteId)
      if (!site || !article.runId) throw new Error('找不到图片关联的采集批次或站点')
      const task = article.taskId ? this.repository.task(article.taskId) : undefined
      const thumbnail = typeof article.fields.thumb === 'string' ? article.fields.thumb.trim() : ''
      const useWatermark = image.url !== thumbnail && Boolean(site.watermarkDataUrl) && (task?.watermark ?? true)
      const imageSite = useWatermark ? site : { ...site, watermarkDataUrl: undefined }
      const extension = extname(image.relativePath)
      const job = { ...image, relativePath: join(dirname(image.relativePath), randomUUID() + extension) }
      const resource = await this.engine.downloadImage(job, imageSite, article.sourceUrl, AbortSignal.any([
        stop, AbortSignal.timeout(this.repository.getSystemSettings().requestTimeoutSeconds * 1000),
      ]))
      await this.repository.saveResource({ ...resource, id: ResourceId(randomUUID()), runId: article.runId, siteId: article.siteId, createdAt: new Date().toISOString() })
      result = { ...image, relativePath: resource.relativePath, status: 'done', error: undefined }
    } catch (failure) {
      if (stop.aborted) return
      result = { ...image, status: 'failed', error: failure instanceof Error ? failure.message : String(failure) }
    }
    await this.repository.updateArticleImages(article.id, (current) => {
      const updated = { ...current, images: current.images?.map(item => item.url === image.url ? result : item) }
      return updated.images?.some(item => item.status === 'pending')
        ? updated
        : localizeArticleImages(updated, this.repository.resourcesForArticles([updated]))
    })
  }

  getSystemSettings: SiteCrawlerHost['getSystemSettings'] = () => this.repository.getSystemSettings()
  saveSystemSettings: SiteCrawlerHost['saveSystemSettings'] = async (settings) => {
    const saved = await this.repository.saveSystemSettings(settings)
    this.engine.setDetailConcurrency(saved.detailConcurrency || this.automaticConcurrency.detail)
    this.resumeImages()
    return saved
  }

  getOverview: SiteCrawlerHost['getOverview'] = timeZone => this.repository.getOverview(timeZone)

  queryLocalData: SiteCrawlerHost['queryLocalData'] = async () => { throw new Error('本地查询未配置') }

  listSites = (): ReturnType<SiteCrawlerRepository['listSites']> => this.repository.listSites()
  saveSite: SiteCrawlerHost['saveSite'] = (site, expectedRevision) => this.repository.saveSite(site, expectedRevision)
  deleteSite: SiteCrawlerHost['deleteSite'] = (id, expectedRevision) => this.repository.deleteSite(id, expectedRevision)
  listRules = (): ReturnType<SiteCrawlerRepository['listRules']> => this.repository.listRules()
  listManagementPage: SiteCrawlerHost['listManagementPage'] = (kind, page, pageSize, siteId, keyword, status) => this.repository.listManagementPage(kind, page, pageSize, siteId, keyword, status)
  listRulesPage: SiteCrawlerHost['listRulesPage'] = (page, pageSize, siteId) => this.repository.listRulesPage(page, pageSize, siteId)
  saveRule: SiteCrawlerHost['saveRule'] = (rule, expectedRevision) => this.repository.saveRule(rule, expectedRevision)
  saveRuleConfiguration: SiteCrawlerHost['saveRuleConfiguration'] = (rule, configuration) => this.repository.saveRuleConfiguration(rule, configuration)
  listRuleRevisions = (): ReturnType<SiteCrawlerRepository['listRuleRevisions']> => this.repository.listRuleRevisions()
  saveRuleRevision: SiteCrawlerHost['saveRuleRevision'] = revision => this.repository.saveRuleRevision(revision)
  deleteRule: SiteCrawlerHost['deleteRule'] = (id, expectedRevision) => this.repository.deleteRule(id, expectedRevision)
  taskArticleStats: SiteCrawlerHost['taskArticleStats'] = id => this.repository.taskArticleStats(id)
  listTasks = (): ReturnType<SiteCrawlerRepository['listTasks']> => this.repository.listTasks()
  saveTask: SiteCrawlerHost['saveTask'] = (task, expectedRevision) => this.withDataOperation(() => this.repository.saveTask(task, expectedRevision))
  deleteTask: SiteCrawlerHost['deleteTask'] = id => this.repository.deleteTask(id)
  transitionTask: SiteCrawlerHost['transitionTask'] = (id, expectedRevision, next) => this.repository.transitionTask(id, expectedRevision, next)
  listResources = (): ReturnType<SiteCrawlerRepository['listResources']> => this.repository.listResources()
  readResourceImage: SiteCrawlerHost['readResourceImage'] = async (id) => {
    const resource = this.repository.resource(id)
    if (resource?.kind !== 'image' || !isAbsolute(resource.storageRoot)) {
      throw new RepositoryError('missing-record', '图片尚未保存到本地')
    }
    const root = await realpath(resource.storageRoot)
    const storedPath = resolve(resource.storageRoot, resource.relativePath)
    const target = resolve(await realpath(dirname(storedPath)), basename(storedPath))
    const child = relative(root, target)
    if (!child || child === '..' || child.startsWith('../') || child.startsWith('..\\') || isAbsolute(child)) {
      throw new RepositoryError('invalid-transition', '图片路径不在资源目录内')
    }
    const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stats = await file.stat()
      const limit = 4 * 1024 * 1024
      if (!stats.isFile() || stats.size > limit) throw new Error('本地图片过大或无法预览，请打开目录查看')
      const buffer = Buffer.alloc(stats.size + 1)
      const { bytesRead } = await file.read({ buffer })
      if (bytesRead !== stats.size) throw new Error('本地文件已变化，请重新预览')
      const bytes = buffer.subarray(0, bytesRead)
      const type = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png'
        : bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'jpeg'
          : /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6)) ? 'gif'
            : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp'
              : null
      if (!type) throw new Error('图片格式无法预览，请打开目录查看')
      return `data:image/${type};base64,${bytes.toString('base64')}`
    } finally {
      await file.close()
    }
  }

  openResourceDirectory: SiteCrawlerHost['openResourceDirectory'] = async (id) => {
    const resource = this.repository.resource(id)
    if (!resource || !isAbsolute(resource.storageRoot)) throw new RepositoryError('missing-record', '找不到资源存放目录')
    const root = await realpath(resource.storageRoot)
    const directory = await realpath(dirname(resolve(resource.storageRoot, resource.relativePath)))
    const child = relative(root, directory)
    if (child === '..' || child.startsWith('../') || child.startsWith('..\\') || isAbsolute(child)) {
      throw new RepositoryError('invalid-transition', '资源路径不在配置的存放目录内')
    }
    await openNativePath(directory, AbortSignal.timeout(10_000))
  }

  deleteResource: SiteCrawlerHost['deleteResource'] = id => this.withDataOperation(() => {
    const operation = this.resourceDeletion.then(async () => {
      const resource = this.repository.resource(id)
      if (!resource) return
      const path = resolve(resource.storageRoot, resource.relativePath)
      const shared = this.repository.listResources().some(other => other.id !== id &&
        resolve(other.storageRoot, other.relativePath) === path)
      if (!shared) await this.unlinkResource(resource.storageRoot, path)
      await this.repository.deleteResources([id])
    })
    this.resourceDeletion = operation.catch(() => {
      // The caller receives this failure; later deletions can still proceed.
    })
    return operation
  })

  private async unlinkResource(storageRoot: string, target: string): Promise<void> {
    const inside = (root: string, path: string) => {
      const child = relative(root, path)
      return child !== '' && !child.startsWith('..') && !isAbsolute(child)
    }
    if (!isAbsolute(storageRoot) || !inside(storageRoot, target)) {
      throw new RepositoryError('invalid-transition', '资源路径不在配置的存放目录内')
    }
    try {
      const root = await realpath(storageRoot)
      const directory = await realpath(dirname(target))
      const file = resolve(directory, basename(target))
      if (!inside(root, file)) throw new RepositoryError('invalid-transition', '资源路径不在配置的存放目录内')
      await unlink(file)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }

  listResourcesPage: SiteCrawlerHost['listResourcesPage'] = (page, pageSize, siteId, kind, keyword) => this.repository.listResourcesPage(page, pageSize, siteId, kind, keyword)
  listArticles = (): ReturnType<SiteCrawlerRepository['listArticles']> => this.repository.listArticles()
  listArticlesPage: SiteCrawlerHost['listArticlesPage'] = (page, pageSize, siteId, keyword, contentStatus, rewriteStatus) => this.localizePage(this.repository.listArticlesPage(page, pageSize, siteId, keyword, contentStatus, rewriteStatus))
  listTaskArticlesPage: SiteCrawlerHost['listTaskArticlesPage'] = (taskId, page, pageSize, query) => this.localizePage(this.repository.listTaskArticlesPage(taskId, page, pageSize, query))
  private localizePage(page: ArticlePage): ArticlePage {
    if (!page.items.length) return page
    const resources = this.repository.allResourcesForArticles(page.items)
    const byPage = new Map<string, ResourceRecord[]>()
    for (const resource of resources) {
      const key = JSON.stringify([resource.siteId, resource.detailUrl])
      const group = byPage.get(key)
      if (group) group.push(resource)
      else byPage.set(key, [resource])
    }
    return { ...page, resources, items: page.items.map(article =>
      localizeArticleImages(article, byPage.get(JSON.stringify([article.siteId, article.sourceUrl])) ?? [])) }
  }
  listRunArticles: SiteCrawlerHost['listRunArticles'] = runId => this.repository.listRunArticles(runId)
  deleteArticles: SiteCrawlerHost['deleteArticles'] = ids => this.repository.deleteArticles(ids)
  deleteArticlesWithImages: SiteCrawlerHost['deleteArticlesWithImages'] = ids => this.removeArticles(ids)
  clearTaskArticles: SiteCrawlerHost['clearTaskArticles'] = async (taskId, deleteFiles) => {
    const result = await this.removeArticles(
      this.repository.listTaskArticlesPage(taskId, 1, Number.MAX_SAFE_INTEGER).items.map(article => article.id),
      deleteFiles,
      this.repository.resourcesForTask(taskId),
    )
    await this.repository.clearTaskProgress(taskId)
    return result
  }
  rewriteArticle: SiteCrawlerHost['rewriteArticle'] = async (id, promptId, contentType) => {
    this.generationController.signal.throwIfAborted()
    if (this.activeRewrites.has(id)) throw new RepositoryError('invalid-transition', '此条数据正在仿写')
    const completion = this.withDataOperation(async () => {
      const [article] = this.repository.articles([id])
      if (!article) throw new RepositoryError('missing-record', '采集数据已删除')
      const readiness = articleCollectionReadiness(article)
      if (readiness !== 'ready') {
        const messages = {
          filtered: '该条目已过滤',
          'content-failed': '正文采集失败，请先重试采集',
          'missing-content': '采集数据没有原始正文',
          'images-failed': '图片下载失败，请先重试采集',
          'images-pending': '图片还在下载，请等待完成',
        }
        throw new RepositoryError('invalid-transition', messages[readiness])
      }
      const storedType = article.fields.contentType
      if ((storedType === 'software' || storedType === 'game') && storedType !== contentType) {
        throw new RepositoryError('invalid-transition', '所选类型与采集数据的内容类型不一致')
      }
      const prompt = this.repository.readRewritePrompts().prompts.find(item => item.id === promptId && item.type === contentType)
      if (!prompt) throw new RepositoryError('missing-record', '请选择与内容类型匹配的提示词')
      const resources = this.repository.resourcesForArticles([article])
      const source = localizeArticleImages(article, resources).fields.content
      const content = typeof source === 'string' ? source : source?.join('\n') ?? ''
      const generated = await this.generateArticleRewrite(prompt.content.replaceAll('{content}', () => content), this.generationController.signal)
      this.generationController.signal.throwIfAborted()
      const localized = localizeArticleImages({ ...article, rewrittenContent: validateRewriteHtml(generated) }, resources)
      const saved = await this.repository.saveArticleRewrite(id, 'done', localized.rewrittenContent, prompt.name)
      return localizeArticleImages(saved, resources)
    })
    this.activeRewrites.set(id, completion)
    try {
      return await completion
    } finally {
      this.activeRewrites.delete(id)
    }
  }
  listSyncTargets: SiteCrawlerHost['listSyncTargets'] = () => this.repository.listSyncTargets()
  saveSyncTarget: SiteCrawlerHost['saveSyncTarget'] = target => this.repository.saveSyncTarget(target)
  deleteSyncTarget: SiteCrawlerHost['deleteSyncTarget'] = id => this.repository.deleteSyncTarget(id)
  testSyncTarget: SiteCrawlerHost['testSyncTarget'] = target => this.mysqlSync.test(target)
  listMysqlColumns: SiteCrawlerHost['listMysqlColumns'] = (targetId, table) => this.mysqlSync.columns(targetId, table)
  listFieldMappings: SiteCrawlerHost['listFieldMappings'] = () => this.repository.listFieldMappings()
  saveFieldMapping: SiteCrawlerHost['saveFieldMapping'] = mapping => this.repository.saveFieldMapping(mapping)
  deleteFieldMapping: SiteCrawlerHost['deleteFieldMapping'] = id => this.repository.deleteFieldMapping(id)
  listSyncRuns: SiteCrawlerHost['listSyncRuns'] = () => this.repository.listSyncRuns()
  syncArticles: SiteCrawlerHost['syncArticles'] = targetId => this.withDataOperation(() => this.mysqlSync.synchronize(targetId))
  listTaskRuns: SiteCrawlerHost['listTaskRuns'] = () => this.repository.listTaskRuns()
  listMysqlCategories: SiteCrawlerHost['listMysqlCategories'] = targetId => this.mysqlSync.categories(targetId)
  readRewritePrompts: SiteCrawlerHost['readRewritePrompts'] = () => this.repository.readRewritePrompts()
  saveRewritePrompts: SiteCrawlerHost['saveRewritePrompts'] = settings => this.repository.saveRewritePrompts(settings)
  listSyncTasks: SiteCrawlerHost['listSyncTasks'] = () => this.repository.listSyncTasks()
  saveSyncTask: SiteCrawlerHost['saveSyncTask'] = task => this.withDataOperation(() => this.saveSynchronizationTask(task))
  deleteSyncTask: SiteCrawlerHost['deleteSyncTask'] = (id) => {
    if (this.activeSync.has(id)) throw new RepositoryError('invalid-transition', `Sync task ${id} is running`)
    return this.repository.deleteSyncTask(id)
  }
  startSyncTask: SiteCrawlerHost['startSyncTask'] = id => this.withDataOperation(() => this.startSynchronizationTask(id))
  getArticleSyncStatus: SiteCrawlerHost['getArticleSyncStatus'] = id => this.repository.getArticleSyncStatus(id)
  listSyncLogsPage: SiteCrawlerHost['listSyncLogsPage'] = (taskId, page, pageSize) => this.repository.listSyncLogsPage(taskId, page, pageSize)

  testRule(request: RuleTestRequest): Promise<RuleTestResult> { return this.engine.testRule(request) }
  testListSource: SiteCrawlerHost['testListSource'] = request => this.engine.testListSource(request)
  testDetailSource: SiteCrawlerHost['testDetailSource'] = request => this.engine.testDetailSource(request)
  /** @param request - generation or validation inputs. @returns a verified draft; failures leave saved rules untouched. */
  async buildAiRule(request: AiRuleRequest): Promise<AiRuleResult> {
    this.generationController.signal.throwIfAborted()
    const deadline = AbortSignal.timeout(this.ruleBuildTimeoutSeconds * 1000)
    const signal = AbortSignal.any([this.generationController.signal, deadline])
    const progress: { stage: 'sample' | 'model' } = { stage: 'sample' }
    const pending = this.prepareAiRule(request, signal, value => { progress.stage = value })
    this.activeRuleBuilds.add(pending)
    try {
      return await pending
    } catch (error) {
      if (deadline.aborted) throw new Error(progress.stage === 'model' ? 'AI 生成规则超时，请稍后重试' : '抓取页面样本超时，请检查页面地址和分页配置', { cause: error })
      throw error
    } finally {
      this.activeRuleBuilds.delete(pending)
    }
  }

  private async prepareAiRule(request: AiRuleRequest, signal: AbortSignal, setStage: (stage: 'sample' | 'model') => void): Promise<AiRuleResult> {
    const site = this.repository.site(request.siteId)
    if (!site) throw new Error('采集站点不存在')
    const sample = this.engine.sampleAiRule?.bind(this.engine)
    const extract = this.engine.extractAiRule?.bind(this.engine)
    if (!sample || !extract) throw new Error('当前采集引擎未提供 AI 规则测试')
    const draft = request.draft
    const settings = this.repository.getSystemSettings()
    if (request.action === 'test') {
      if (!request.extraction) throw new Error('请先生成 AI 规则')
      const extraction = parseAiExtraction(JSON.stringify(request.extraction), draft.kind)
      const samples = await sample(site, draft, settings, signal)
      const preview = verifyAiExtraction(samples, extraction, extract)
      this.rememberRuleSamples(site.id, draft, samples)
      return { extraction, code: exportAiPython(extraction, draft, site.baseUrl), preview }
    }
    let extraction = request.extraction
    let failure: string | undefined
    const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 2000)
    let samples: Awaited<ReturnType<typeof sample>>
    let sampledSelector: string | undefined
    try {
      samples = await sample(site, draft, settings, signal)
      if (draft.kind === 'click') sampledSelector = draft.nextPageSelector
    } catch (error) {
      if (draft.kind !== 'click') throw error
      signal.throwIfAborted()
      samples = await sample(site, draft, settings, signal, true)
      failure = `点击分页失败：${errorMessage(error)}。请根据第一页的样本修正下一页按钮选择器`
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      signal.throwIfAborted()
      setStage('model')
      try {
        if ('firstPageUrl' in draft && draft.firstPageUrl && samples[0] && samples[1]) {
          const { firstPageUrl, ...pagination } = draft
          const previous = extraction && extraction.kind !== 'detail' ? extraction : undefined
          const main = previous && { ...previous, firstPage: undefined }
          const first = previous?.firstPage && { kind: 'list' as const, ...previous.firstPage }
          const homepage = { kind: 'address' as const, url: firstPageUrl }
          const generateList = async (part: AiRuleRequest, page: typeof samples[number], prior: typeof extraction) => {
            if (request.action === 'generate' && attempt === 0) {
              const candidate = inferListSample(page, part.draft.kind === 'api' ? 'json' : 'html')
              if (candidate) {
                try {
                  extract(candidate, page)
                  return candidate
                } catch (error) {
                  failure = errorMessage(error)
                }
              }
            }
            const response = await this.generateRuleRecipe(aiRulePrompt(part, [page], prior, failure), signal)
            return parseAiExtraction(response, part.draft.kind)
          }
          const [html, later] = await Promise.all([
            generateList({ ...request, draft: homepage, extraction: first }, samples[0], first),
            generateList({ ...request, draft: pagination, extraction: main }, samples[1], main),
          ])
          signal.throwIfAborted()
          if (html.kind !== 'list' || later.kind === 'detail') throw new Error('分页需要列表提取规则')
          extraction = { ...later, firstPage: { items: html.items, title: html.title, url: html.url } }
        } else {
          const response = await this.generateRuleRecipe(aiRulePrompt(request, samples, extraction, failure), signal)
          signal.throwIfAborted()
          extraction = parseAiExtraction(response, draft.kind)
        }
        let nextPageSelector: string | undefined
        if (draft.kind === 'click' && extraction.kind === 'list') {
          nextPageSelector = sampledSelector ?? extraction.nextPageSelector ?? draft.nextPageSelector
          if (nextPageSelector !== sampledSelector) {
            setStage('sample')
            samples = await sample(site, { ...draft, nextPageSelector }, settings, signal)
            sampledSelector = nextPageSelector
          }
          extraction = { ...extraction, nextPageSelector }
        }
        const verifiedDraft = draft.kind === 'click' && nextPageSelector ? { ...draft, nextPageSelector } : draft
        const preview = verifyAiExtraction(samples, extraction, extract)
        this.rememberRuleSamples(site.id, verifiedDraft, samples)
        return {
          extraction,
          code: exportAiPython(extraction, verifiedDraft, site.baseUrl),
          preview,
          ...(nextPageSelector ? { nextPageSelector } : {}),
        }
      } catch (error) {
        signal.throwIfAborted()
        failure = errorMessage(error)
      }
    }
    throw new Error(`两次尝试均未通过验证：${failure}`)
  }

  private rememberRuleSamples(siteId: string, draft: AiRuleRequest['draft'], samples: readonly AiRuleSample[]): void {
    const key = JSON.stringify([siteId, draft])
    this.ruleSamples.delete(key)
    this.ruleSamples.set(key, samples)
    if (this.ruleSamples.size > 4) {
      const oldest = this.ruleSamples.keys().next().value
      if (oldest !== undefined) this.ruleSamples.delete(oldest)
    }
  }

  async runPythonRule(request: PythonRuleRunRequest): Promise<PythonRuleRunResult> {
    if (!request.sampleRule) return runPythonRule(this.subprocess, this.sandbox, request)
    const { siteId, draft } = request.sampleRule
    const site = this.repository.site(siteId)
    if (!site) throw new Error('采集站点不存在')
    const signal = AbortSignal.any([this.generationController.signal, AbortSignal.timeout(request.timeoutMs)])
    const samples = this.ruleSamples.get(JSON.stringify([siteId, draft]))
      ?? await this.engine.sampleAiRule?.(site, draft, this.repository.getSystemSettings(), signal)
    if (!samples?.length) throw new Error('当前采集引擎无法提供 Python 测试样本')
    const runs = await Promise.all(samples.map(sample => runPythonRule(this.subprocess, this.sandbox, request, sample)))
    const failed = runs.find(run => run.exitCode !== 0 || run.signal || run.timedOut || run.stdoutTruncated)
    const result = failed ?? runs[0]!
    const combined = {
      ...result,
      stdout: runs.map((run, index) => samples.length > 1 ? `[第 ${index + 1} 页]\n${run.stdout}` : run.stdout).join('\n'),
      stderr: runs.map(run => run.stderr).filter(Boolean).join('\n'),
      durationMs: Math.max(...runs.map(run => run.durationMs)),
    }
    if (failed) {
      return combined.stderr.includes("No module named 'bs4'")
        ? { ...combined, validationError: '当前 Python 缺少 HTML 解析依赖 beautifulsoup4' }
        : combined
    }
    try {
      if (draft.kind === 'detail') {
        parsePythonDetail(runs[0]!.stdout)
      } else {
        const first = parsePythonList(runs[0]!.stdout)
        const second = parsePythonList(runs[1]!.stdout)
        const firstUrls = new Set(first.map(row => row.url))
        if (!second.some(row => !firstUrls.has(row.url))) {
          return { ...combined, validationError: 'Python 输出的第二页没有新增详情链接' }
        }
      }
      return combined
    } catch {
      return { ...combined, validationError: draft.kind === 'detail' ? 'Python 输出缺少标题或正文' : 'Python 输出须包含两页有效的标题和详情链接' }
    }
  }

  clearCollectedData: SiteCrawlerHost['clearCollectedData'] = async () => {
    if (this.clearingData || this.pendingDataOperations || this.active.size || this.activeSync.size || this.imageDownloads.size) {
      throw new RepositoryError('invalid-transition', '请等待采集和同步任务结束后再清空数据')
    }
    this.clearingData = true
    try {
      await this.repository.clearCollectedData()
    } finally {
      this.clearingData = false
    }
  }

  private async withDataOperation<T>(operation: () => Promise<T>): Promise<T> {
    if (this.clearingData) throw new RepositoryError('invalid-transition', '正在清空采集数据，请稍后重试')
    this.pendingDataOperations += 1
    try {
      return await operation()
    } finally {
      this.pendingDataOperations -= 1
    }
  }

  startTask: SiteCrawlerHost['startTask'] = (id, expectedRevision) =>
    this.withDataOperation(() => this.startCollectionTask(id, expectedRevision))

  private async startCollectionTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> {
    if (this.active.has(id) || this.starting.has(id)) {
      throw new RepositoryError('invalid-transition', `Task ${id} already has an active run`)
    }
    this.starting.add(id)
    try {
      const task = this.repository.task(id)
      if (!task) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
      if (task.revision !== expectedRevision) {
        throw new RepositoryError('revision-conflict', `Task ${id} changed before this operation`)
      }
      const site = this.repository.site(task.siteId)
      const listHeader = this.repository.listRules().find(rule => rule.id === task.listRuleId)
      const detailHeader = this.repository.listRules().find(rule => rule.id === task.detailRuleId)
      const listRevision = listHeader?.activeRevisionId ? this.repository.ruleRevision(listHeader.activeRevisionId) : undefined
      const detailRevision = detailHeader?.activeRevisionId ? this.repository.ruleRevision(detailHeader.activeRevisionId) : undefined
      if (!site || !listRevision || !detailRevision) throw new RepositoryError('missing-record', `Task ${id} refers to unavailable configuration`)
      const listPython = listRevision.rule.pythonExtraction ? listRevision.pythonCode : undefined
      const detailPython = detailRevision.rule.pythonExtraction ? detailRevision.pythonCode : undefined
      if ((listRevision.rule.pythonExtraction && !listPython) || (detailRevision.rule.pythonExtraction && !detailPython)) {
        throw new RepositoryError('missing-record', '采集规则缺少 Python 代码')
      }
      const combinedRule = { ...listRevision.rule, detail: detailRevision.rule.detail }
      await this.resetFailedImages(id)
      const reset = await this.repository.resetTaskProgress(id)
      const queued = reset.status === 'queued'
        ? reset
        : await this.repository.transitionTask(id, reset.revision, 'queued')
      const running = await this.repository.transitionTask(id, queued.revision, 'running')
      const run: TaskRunRecord = {
        id: TaskRunId(randomUUID()), taskId: id, attempt: this.repository.nextTaskRunAttempt(id), status: 'running',
        startedAt: new Date().toISOString(), finishedAt: null, failure: null,
      }
      await this.repository.saveTaskRun(run)
      const controller = new AbortController()
      const active: ActiveRun = { runId: run.id, intent: 'run', completion: Promise.resolve(), controller }
      const detailAiExtraction = detailRevision.rule.aiExtraction
      const completion = this.execute(running, run, site, combinedRule, {
        ...(detailAiExtraction ? { detailAiExtraction } : {}),
        ...(listPython ? { extractListWithPython: async sample => parsePythonList(await this.runSavedPython(listPython, 'list', sample, controller.signal)) } : {}),
        ...(detailPython ? { extractDetailWithPython: async sample => parsePythonDetail(await this.runSavedPython(detailPython, 'detail', sample, controller.signal)) } : {}),
      }, controller.signal, active)
      this.active.set(id, { ...active, completion })
      this.resumeImages()
      return running
    } finally {
      this.starting.delete(id)
    }
  }

  async pauseTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> {
    const active = this.active.get(id)
    if (!active) throw new RepositoryError('invalid-transition', `Task ${id} is not running`)
    const task = await this.repository.transitionTask(id, expectedRevision, 'pausing')
    active.intent = 'pause'
    active.controller.abort('paused')
    await this.engine.pause(active.runId)
    return task
  }

  async cancelTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> {
    const task = this.repository.task(id)
    if (!task) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
    const active = this.active.get(id)
    if (!active) return this.repository.transitionTask(id, expectedRevision, 'cancelled')
    const cancelling = await this.repository.transitionTask(id, expectedRevision, 'cancelling')
    active.intent = 'cancel'
    active.controller.abort('cancelled')
    await this.engine.cancel(active.runId)
    return cancelling
  }

  /** Cancel and await every process-owned run during plugin disposal. */
  async close(): Promise<void> {
    this.imageController.abort()
    await Promise.allSettled(this.imageDownloads.values())
    this.generationController.abort()
    await Promise.allSettled([...this.activeRewrites.values(), ...this.activeRuleBuilds])
    await Promise.all([...this.active.values()].map(async (active) => {
      active.intent = 'cancel'
      active.controller.abort('cancelled')
      await this.engine.cancel(active.runId)
      await active.completion
    }))
    await Promise.allSettled(this.activeSync.values())
  }

  private async saveSynchronizationTask(task: SyncTaskRecord): Promise<SyncTaskRecord> {
    if (task.apkDestination) {
      const { ftpId, root, directory } = task.apkDestination
      const ftp = this.getFtp()
      if (!(await ftp.list()).some(profile => profile.id === ftpId && profile.root === root)) throw new Error('请重新选择有效的 FTP 和目标目录')
      await ftp.browse(ftpId, directory)
    }
    if (!this.repository.syncTarget(task.targetId)) throw new RepositoryError('missing-record', `Sync target ${task.targetId} does not exist`)
    const scope = task.scope
    if (scope.mode === 'batch' && !this.repository.listTaskRuns().some(run => run.id === scope.runId)) {
      throw new RepositoryError('missing-record', `Collection batch ${scope.runId} does not exist`)
    }
    if (scope.mode === 'fixed' && this.repository.articles(scope.articleIds).length !== scope.articleIds.length) {
      throw new RepositoryError('missing-record', 'One or more selected articles no longer exist')
    }
    const articles = (scope.mode === 'batch'
      ? this.repository.listRunArticles(scope.runId)
      : this.repository.articles(scope.articleIds)).filter(canSynchronizeArticle)
    if (!articles.length) throw new RepositoryError('invalid-transition', '所选范围内没有已完成仿写且可同步的文章')
    const sourceCategories = new Set(articles.map((article) => {
      const value = article.fields.catType
      return (typeof value === 'string' ? value : value?.[0] ?? '').trim() || '未分类'
    }))
    const categoryMappings = task.categoryMappings ?? []
    const mappedSourceCategories = new Set(categoryMappings.map(mapping => mapping.sourceCategory))
    if (categoryMappings.length !== sourceCategories.size || mappedSourceCategories.size !== sourceCategories.size || categoryMappings.some(mapping => !sourceCategories.has(mapping.sourceCategory))) {
      throw new RepositoryError('invalid-transition', 'Every source category must have exactly one target category mapping')
    }
    const categories = await this.mysqlSync.categories(task.targetId)
    const targetCategories = new Map(categories.map(category => [category.id, category]))
    if (categoryMappings.some(mapping => !targetCategories.has(mapping.targetCategoryId))) {
      throw new RepositoryError('missing-record', 'One or more mapped target categories no longer exist')
    }
    const normalizedMappings = categoryMappings.map(mapping => ({ ...mapping, targetCategoryName: targetCategories.get(mapping.targetCategoryId)!.name }))
    const first = normalizedMappings[0]
    if (!first) throw new RepositoryError('invalid-transition', 'The selected data contains no categories to map')
    return this.repository.saveSyncTask({ ...task, categoryId: first.targetCategoryId, categoryName: first.targetCategoryName, categoryMappings: normalizedMappings, status: 'queued', total: 0, processed: 0, succeeded: 0, failed: 0, skipped: 0, detail: '', startedAt: null, finishedAt: null })
  }

  private async startSynchronizationTask(id: SyncTaskId): Promise<SyncTaskRecord> {
    if (this.activeSync.has(id)) throw new RepositoryError('invalid-transition', `Sync task ${id} is already running`)
    const task = this.repository.syncTask(id)
    if (!task) throw new RepositoryError('missing-record', `Sync task ${id} does not exist`)
    await this.repository.clearSyncLogs(id)
    const now = new Date().toISOString()
    const running = await this.repository.updateSyncTask(id, current => ({
      ...current, status: 'running', total: 0, processed: 0, succeeded: 0, failed: 0, skipped: 0,
      detail: '', startedAt: now, finishedAt: null, updatedAt: now,
    }))
    const completion = this.mysqlSync.executeTask(running).finally(() => this.activeSync.delete(id))
    this.activeSync.set(id, completion)
    void completion.catch(() => undefined)
    return running
  }

  private async waitForTaskImages(id: TaskId, signal: AbortSignal): Promise<void> {
    while (true) {
      signal.throwIfAborted()
      if (this.repository.taskImageStatus(id).pending === 0) return
      await delay(500, undefined, { signal })
    }
  }

  private taskOutcome(id: TaskId, filtered = 0): { status: 'completed' | 'partial' | 'failed'; detail: string } {
    return taskOutcomeFromStats(this.repository.taskArticleStats(id), filtered)
  }

  private async runSavedPython(code: string, ruleType: 'list' | 'detail', sample: AiRuleSample, signal: AbortSignal): Promise<string> {
    const settings = this.repository.getSystemSettings()
    const timeoutMs = Math.min(60_000, settings.requestTimeoutSeconds * 1000)
    const result = await runPythonRule(this.subprocess, this.sandbox, { code, ruleType, argument: '', timeoutMs }, sample, signal)
    if (result.timedOut) throw new Error('Python 采集脚本运行超时')
    if (result.stdoutTruncated) throw new Error('Python 采集脚本输出超过上限')
    if (result.exitCode !== 0 || result.signal) throw new Error(result.stderr.trim().slice(0, 2000) || 'Python 采集脚本运行失败')
    return result.stdout
  }

  private async execute(
    task: TaskRecord,
    run: TaskRunRecord,
    site: NonNullable<ReturnType<SiteCrawlerRepository['site']>>,
    rule: RuleTestRequest['rule'],
    extractors: Pick<EngineRunRequest, 'detailAiExtraction' | 'extractListWithPython' | 'extractDetailWithPython'>,
    signal: AbortSignal,
    active: ActiveRun,
  ): Promise<void> {
    let filtered = 0
    try {
      await this.engine.run({
        task, run, site, rule, signal, ...extractors, ...this.repository.getSystemSettings(),
        shouldSkipArticle: sourceUrl => this.repository.hasArticle(site.id, sourceUrl),
        onProgress: (discovered, processed, skipped) => this.repository.updateTaskProgress(task.id, discovered, processed, skipped).then(() => undefined),
        onArticle: async (article) => {
          await this.repository.saveArticle({
            id: ArticleId(randomUUID()), taskId: task.id, runId: run.id, siteId: site.id, ...article,
            fields: rule.detail.contentType ? { ...article.fields, contentType: rule.detail.contentType } : article.fields,
            collectionStatus: 'collected', collectionError: undefined,
            rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: new Date().toISOString(),
          })
          this.resumeImages()
        },
        onArticleFiltered: async (_url, article, filterReason) => {
          await this.repository.saveArticle({ ...article, id: ArticleId(randomUUID()), taskId: task.id, runId: run.id, siteId: site.id,
            fields: { ...article.fields, ...(rule.detail.contentType ? { contentType: rule.detail.contentType } : {}) },
            collectionStatus: 'filtered', filterReason, rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: new Date().toISOString() })
          filtered += 1
        },
        onArticleFailure: async failure => this.repository.saveArticleFailure({
          id: ArticleId(randomUUID()), taskId: task.id, runId: run.id, siteId: site.id,
          sourceUrl: failure.sourceUrl, title: failure.title, fields: failure.fields ?? {}, downloadStatus: failure.downloadStatus, images: [],
          collectionStatus: 'failed', collectionError: failure.error,
          rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: new Date().toISOString(),
        }),
        onResource: async resource => this.repository.saveResource({
          id: ResourceId(randomUUID()), runId: run.id, siteId: site.id, ...resource, createdAt: new Date().toISOString(),
        }),
      })
      await this.waitForTaskImages(task.id, signal)
      const latest = this.repository.task(task.id)
      const intent = this.active.get(task.id)?.intent ?? active.intent
      const outcome = this.taskOutcome(task.id, filtered)
      const finalStatus = intent === 'pause' ? 'paused' : intent === 'cancel' ? 'cancelled' : outcome.status
      if (latest && (latest.status === 'running' || latest.status === 'pausing' || latest.status === 'cancelling')) {
        await this.repository.transitionTask(task.id, latest.revision, finalStatus)
      }
      await this.repository.updateTaskRun(run.id, current => ({
        ...current,
        status: finalStatus,
        finishedAt: new Date().toISOString(),
        failure: finalStatus === 'completed' || finalStatus === 'paused' || finalStatus === 'cancelled'
          ? null
          : { kind: 'navigation', code: finalStatus === 'partial' ? 'partial-failures' : 'run-failed', detail: outcome.detail, retryable: true },
      }))
    } catch (error) {
      const latest = this.repository.task(task.id)
      const intent = this.active.get(task.id)?.intent ?? active.intent
      const outcome = this.taskOutcome(task.id)
      const finalStatus = intent === 'pause' ? 'paused' : intent === 'cancel' ? 'cancelled' : outcome.status
      if (latest && (latest.status === 'running' || latest.status === 'pausing' || latest.status === 'cancelling')) {
        await this.repository.transitionTask(task.id, latest.revision, finalStatus)
      }
      await this.repository.updateTaskRun(run.id, current => ({
        ...current,
        status: finalStatus,
        finishedAt: new Date().toISOString(),
        failure: intent === 'run'
          ? {
              kind: 'navigation', code: finalStatus === 'partial' ? 'partial-failures' : 'run-failed',
              detail: [outcome.detail, error instanceof Error ? error.message : String(error)].filter(Boolean).join('；'),
              retryable: true,
            }
          : { kind: 'cancelled', code: 'cancelled', detail: intent === 'pause' ? 'Run paused by the user' : 'Run cancelled by the user' },
      }))
    } finally {
      this.active.delete(task.id)
    }
  }

  private async removeArticles(ids: readonly ArticleId[], deleteFiles = true, taskResources?: readonly ResourceRecord[]) {
    const articles = this.repository.articles(ids)
    const resources = taskResources ?? this.repository.resourcesForArticles(articles)
    const deletedArticles = await this.repository.deleteArticles(ids)
    if (!deleteFiles) {
      const deletedResources = await this.repository.deleteResources(resources.map(resource => resource.id))
      return { deletedArticles, deletedResources, failedImages: 0 }
    }
    let deletedResources = 0
    let failedImages = 0
    for (const resource of resources) {
      try {
        await this.deleteResource(resource.id)
        deletedResources += 1
      } catch (error) {
        failedImages += 1
        console.error('采集图片删除失败', error)
      }
    }
    return { deletedArticles, deletedResources, failedImages }
  }
}
