import type { ManagementPage } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
/** Authenticated Remote surface for the site-crawler business capability. */
import { z } from 'zod'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { RewritePromptSettings } from '@deepseek-ai/dsh-experimental-site-crawler-contract/types'
import { ftpConnectionSchema, ftpIdSchema, ftpPathSchema, crawlerSystemSettingsSchema, rewritePromptSettingsSchema, siteCrawlerResourceImageId, siteCrawlerResourceImagePath, taskArticleQuerySchema } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  FtpId, FtpEntry, FtpSummary, FtpConnection, AiRuleRequest, AiRuleResult, DetailSourceTestRequest, DetailSourceTestResult, ListSourceTestRequest, ListSourceTestResult, PythonRuleRunRequest, PythonRuleRunResult, RuleRecord, RuleRevisionRecord, RuleTestRequest, RuleTestResult,
  ArticleId, ResourceId, SiteId, SiteRecord, TaskId, TaskRecord, TaskRunId,
  RuleId,
  SyncTargetId, FieldMappingId, SyncTargetRecord, FieldMappingRecord, SyncTaskId, SyncTaskRecord,
  CrawlerSystemSettings, CrawlerOverview, LocalQueryResult, ArticleSyncStatus, ArticleDeleteResult, ArticlePage, ArticleRecord, MysqlCategory, MysqlColumn, ResourcePage, RulePage, SyncLogPage, SyncResult, SyncTargetSummary, TaskArticleQuery,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract/types'
import type { SiteCrawlerSnapshot } from './types.ts'
import { aiRuleRequestSchema, detailSourceTestRequestSchema, fieldMappingRecordSchema, listSourceTestRequestSchema, pythonRuleRunRequestSchema, ruleRecordSchema, ruleRevisionRecordSchema, ruleTestRequestSchema, siteRecordSchema, syncTargetRecordSchema, syncTaskRecordSchema, taskRecordSchema } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

export type { SiteCrawlerSnapshot } from './types.ts'

/** Site-crawler queries and commands exposed through the authenticated gateway. */
export class SiteCrawlerRemote extends TypertRemoteService {
  static inject = ['siteCrawler']

  /** @param ctx - Host carrying the crawler service. */
  constructor(ctx: Context) {
    super(ctx, 'siteCrawlerRemote', { namespace: 'siteCrawler' })
    ctx.inject(['connection'], (scope) => {
      scope.effect(() => scope.connection.fetch.register({
        path: siteCrawlerResourceImagePath,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: request => this.serveResourceImage(request),
      }), 'site-crawler: article image preview')
    })
  }

  private async serveResourceImage(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const id = siteCrawlerResourceImageId(url.pathname + url.search)
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    if (!id) return new Response(null, { status: 400, headers })
    try {
      const image = await this.ctx.siteCrawler.readResourceImage(id)
      const mimeEnd = image.indexOf(';')
      const bytes = Uint8Array.from(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
      return new Response(bytes, { headers: { ...headers, 'Content-Type': image.slice(5, mimeEnd) } })
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const code = 'code' in error ? error.code : undefined
      const status = code === 'missing-record' || code === 'ENOENT' ? 404 : code === 'invalid-transition' ? 403 : 500
      return new Response(null, { status, headers })
    }
  }

  /** @returns current durable dashboard state. */
  @Remote
  snapshot(): SiteCrawlerSnapshot { return this.pageSnapshot('full') }

  /** @param page - Dashboard page requesting its initial data.
   * @returns Metadata and the collections used by that page.
   */
  @Remote
  pageSnapshot(page: string): SiteCrawlerSnapshot {
    if (page === 'tasks' || page === 'rules') return {
      sites: this.ctx.siteCrawler.listSites(), rules: [], ruleRevisions: [], tasks: [], resources: [], articles: [],
      syncTargets: [], fieldMappings: [], syncRuns: [], taskRuns: [], syncTasks: [],
    }
    const tasks = this.ctx.siteCrawler.listTasks()
    return {
      sites: this.ctx.siteCrawler.listSites(), rules: this.ctx.siteCrawler.listRules(),
      ruleRevisions: this.ctx.siteCrawler.listRuleRevisions(), tasks,
      resources: ['full','storage','sync'].includes(page) ? this.ctx.siteCrawler.listResources() : [],
      articles: ['full','sync'].includes(page) ? this.ctx.siteCrawler.listArticles() : [],
      ...(page === 'tasks' ? { taskStats: Object.fromEntries(tasks.map(task => [task.id, this.ctx.siteCrawler.taskArticleStats(task.id)])) } : {}),
      syncTargets: this.ctx.siteCrawler.listSyncTargets(), fieldMappings: this.ctx.siteCrawler.listFieldMappings(), syncRuns: this.ctx.siteCrawler.listSyncRuns(),
      taskRuns: this.ctx.siteCrawler.listTaskRuns(), syncTasks: this.ctx.siteCrawler.listSyncTasks(),
    }
  }

  /** @returns one filtered page of persisted rules. */
  @Remote
  listManagementPage(kind: string, page: number, pageSize: number, siteId: string, keyword: string, status: string): ManagementPage { return this.ctx.siteCrawler.listManagementPage(kind, page, pageSize, siteId, keyword, status) }

  @Remote
  listRulesPage(page: number, pageSize: number, siteId: SiteId | null): RulePage { return this.ctx.siteCrawler.listRulesPage(page, pageSize, siteId) }

  /** @param site - validated site record. @param expectedRevision - current revision or null for create. @returns saved site. */
  @Remote
  saveSite(site: SiteRecord, expectedRevision: number | null): Promise<SiteRecord> {
    return this.ctx.siteCrawler.saveSite(siteRecordSchema.parse(site), expectedRevision)
  }

  /** @param id - site id. @param expectedRevision - current revision. @returns when the site is deleted. */
  @Remote
  deleteSite(id: SiteId, expectedRevision: number): Promise<void> {
    return this.ctx.siteCrawler.deleteSite(id, expectedRevision)
  }

  /** @param rule - rule header. @param expectedRevision - current revision or null for create. @returns saved rule. */
  @Remote
  saveRule(rule: RuleRecord, expectedRevision: number | null): Promise<RuleRecord> {
    return this.ctx.siteCrawler.saveRule(ruleRecordSchema.parse(rule), expectedRevision)
  }

  /** @returns the normally saved rule with its single current configuration. */
  @Remote
  saveRuleConfiguration(rule: RuleRecord, configuration: RuleRevisionRecord): Promise<RuleRecord> {
    return this.ctx.siteCrawler.saveRuleConfiguration(ruleRecordSchema.parse(rule), ruleRevisionRecordSchema.parse(configuration))
  }

  /** @param revision - immutable validated revision. @returns persisted revision. */
  @Remote
  saveRuleRevision(revision: RuleRevisionRecord): Promise<RuleRevisionRecord> {
    return this.ctx.siteCrawler.saveRuleRevision(ruleRevisionRecordSchema.parse(revision))
  }

  /** @returns when an unreferenced rule and all its revisions are deleted. */
  @Remote
  deleteRule(id: RuleId, expectedRevision: number): Promise<void> { return this.ctx.siteCrawler.deleteRule(id, expectedRevision) }

  /** @param task - task record. @param expectedRevision - current revision or null for create. @returns saved task. */
  @Remote
  saveTask(task: TaskRecord, expectedRevision: number | null): Promise<TaskRecord> {
    return this.ctx.siteCrawler.saveTask(taskRecordSchema.parse(task), expectedRevision)
  }

  /** @returns when a non-running task is deleted. */
  @Remote
  deleteTask(id: TaskId): Promise<void> { return this.ctx.siteCrawler.deleteTask(id) }

  /** @param request - bounded rule test. @returns extraction preview. */
  @Remote
  testRule(request: RuleTestRequest): Promise<RuleTestResult> { return this.ctx.siteCrawler.testRule(ruleTestRequestSchema.parse(request)) }

  /** @param request - list source test. @returns detected title and detail URLs. */
  @Remote
  testListSource(request: ListSourceTestRequest): Promise<ListSourceTestResult> {
    return this.ctx.siteCrawler.testListSource(listSourceTestRequestSchema.parse(request))
  }

  /** @param request - fixed detail source test. @returns the normalized detail fields. */
  @Remote
  testDetailSource(request: DetailSourceTestRequest): Promise<DetailSourceTestResult> {
    return this.ctx.siteCrawler.testDetailSource(detailSourceTestRequestSchema.parse(request))
  }

  /** @param request - rule draft and optional repair feedback. @returns the validated draft and preview. */
  @Remote
  buildAiRule(request: AiRuleRequest): Promise<AiRuleResult> {
    return this.ctx.siteCrawler.buildAiRule(aiRuleRequestSchema.parse(request))
  }

  /** @param request - bounded Python source and argument. @returns real process output and exit facts. */
  @Remote
  runPythonRule(request: PythonRuleRunRequest): Promise<PythonRuleRunResult> {
    return this.ctx.siteCrawler.runPythonRule(pythonRuleRunRequestSchema.parse(request))
  }

  /** @param id - task id. @param expectedRevision - optimistic revision. @returns running task. */
  @Remote
  startTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> { return this.ctx.siteCrawler.startTask(id, expectedRevision) }

  /** @param id - task id. @param expectedRevision - optimistic revision. @returns pausing task. */
  @Remote
  pauseTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> { return this.ctx.siteCrawler.pauseTask(id, expectedRevision) }

  /** @param id - task id. @param expectedRevision - optimistic revision. @returns cancelling or cancelled task. */
  @Remote
  cancelTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> { return this.ctx.siteCrawler.cancelTask(id, expectedRevision) }

  /** @param siteId - site id. @returns articles collected for that site. */
  @Remote
  articlesFor(siteId: SiteId): SiteCrawlerSnapshot['articles'] {
    return this.ctx.siteCrawler.listArticles().filter(article => article.siteId === siteId)
  }

  /** @returns one filtered page of persisted articles. */
  @Remote
  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string, contentStatus: string, rewriteStatus: string): ArticlePage {
    return this.ctx.siteCrawler.listArticlesPage(page, pageSize, siteId, keyword, taskArticleQuerySchema.shape.contentStatus.parse(contentStatus), z.enum(['all','raw','rewriting','done']).parse(rewriteStatus))
  }

  /** @returns one page of articles collected by a task. */
  @Remote listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number, query: TaskArticleQuery): ArticlePage {
    return this.ctx.siteCrawler.listTaskArticlesPage(taskId, page, pageSize, taskArticleQuerySchema.parse(query))
  }

  /** @returns all articles associated with one collection run, including legacy resource-linked records. */
  @Remote listRunArticles(runId: TaskRunId): readonly ArticleRecord[] { return this.ctx.siteCrawler.listRunArticles(runId) }

  /** @returns the number of deleted persisted articles. */
  @Remote
  deleteArticles(ids: readonly ArticleId[]): Promise<number> { return this.ctx.siteCrawler.deleteArticles(ids) }

  /** Delete articles and their local images; file failures do not roll back rows. */
  @Remote deleteArticlesWithImages(ids: readonly ArticleId[]): Promise<ArticleDeleteResult> { return this.ctx.siteCrawler.deleteArticlesWithImages(ids) }

  /** Clear every article collected by one task. */
  /** Remove persisted collection and synchronization records. */
  @Remote clearCollectedData(): Promise<void> { return this.ctx.siteCrawler.clearCollectedData() }
  @Remote clearTaskArticles(taskId: TaskId, deleteFiles: boolean): Promise<ArticleDeleteResult> {
    return this.ctx.siteCrawler.clearTaskArticles(taskId, deleteFiles)
  }

  /** Persist one article's rewrite state and output. */
  /** Start a model-backed rewrite for one collected article. */
  @Remote rewriteArticle(id: ArticleId, promptId: string, contentType: 'software' | 'game'): Promise<ArticleRecord> {
    return this.ctx.siteCrawler.rewriteArticle(id, z.uuid().parse(promptId), z.enum(['software', 'game']).parse(contentType))
  }

  /** @returns one filtered page of persisted resources. */
  @Remote
  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: 'image' | 'apk' | 'xapk' | 'json' | null, keyword: string): ResourcePage {
    return this.ctx.siteCrawler.listResourcesPage(page, pageSize, siteId, kind, keyword)
  }

  /** @param id - Local resource to remove. */
  @Remote deleteResource(id: ResourceId): Promise<void> { return this.ctx.siteCrawler.deleteResource(id) }

  /** @param id - Resource whose containing directory opens in the host file manager. */
  @Remote openResourceDirectory(id: ResourceId): Promise<void> { return this.ctx.siteCrawler.openResourceDirectory(id) }

  /** @param id - Local image record. @returns The file as an image data URL. */
  @Remote readResourceImage(id: ResourceId): Promise<string> { return this.ctx.siteCrawler.readResourceImage(id) }

  /** Save a MySQL 5.7 target without returning its password. */
  @Remote saveSyncTarget(target: SyncTargetRecord): Promise<SyncTargetSummary> { return this.ctx.siteCrawler.saveSyncTarget(syncTargetRecordSchema.parse(target)) }
  /** Delete one target and its mappings. */
  @Remote deleteSyncTarget(id: SyncTargetId): Promise<void> { return this.ctx.siteCrawler.deleteSyncTarget(id) }
  /** Test credentials and return visible tables. */
  @Remote testSyncTarget(target: SyncTargetRecord): Promise<readonly string[]> { return this.ctx.siteCrawler.testSyncTarget(syncTargetRecordSchema.parse(target)) }
  /** Return columns for a table in the selected target. */
  @Remote listMysqlColumns(targetId: SyncTargetId, table: string): Promise<readonly MysqlColumn[]> { return this.ctx.siteCrawler.listMysqlColumns(targetId, table) }
  /** Save a local-to-target field mapping. */
  @Remote saveFieldMapping(mapping: FieldMappingRecord): Promise<FieldMappingRecord> { return this.ctx.siteCrawler.saveFieldMapping(fieldMappingRecordSchema.parse(mapping)) }
  /** Delete one field mapping. */
  @Remote deleteFieldMapping(id: FieldMappingId): Promise<void> { return this.ctx.siteCrawler.deleteFieldMapping(id) }
  /** Synchronize every collected article through the selected target mappings. */
  @Remote syncArticles(targetId: SyncTargetId): Promise<SyncResult> { return this.ctx.siteCrawler.syncArticles(targetId) }
  /** Return the saved rewrite prompt list and default selection. */
  /** @param timeZone - IANA time zone from the browser. @returns Current overview statistics. */
  @Remote getOverview(timeZone: string): CrawlerOverview {
    return this.ctx.siteCrawler.getOverview(z.string().max(100).parse(timeZone))
  }

  @Remote retryTaskImages(id: TaskId): Promise<void> { return this.ctx.siteCrawler.retryTaskImages(id) }
  private get ftp() {
    const service = this.ctx.get('siteCrawlerFtp')
    if (!service) throw new Error('FTP 凭据服务尚未就绪')
    return service
  }
  @Remote listFtpConnections(): Promise<FtpSummary[]> { return this.ftp.list() }
  @Remote saveFtpConnection(connection: FtpConnection): Promise<FtpSummary> { return this.ftp.save(ftpConnectionSchema.parse(connection)) }
  @Remote deleteFtpConnection(id: FtpId): Promise<void> { return this.ftp.remove(ftpIdSchema.parse(id)) }
  @Remote testFtpConnection(connection: FtpConnection): Promise<void> { return this.ftp.test(ftpConnectionSchema.parse(connection)) }
  @Remote browseFtpDirectory(id: FtpId, path: string[]): Promise<FtpEntry[]> { return this.ftp.browse(ftpIdSchema.parse(id), ftpPathSchema.parse(path)) }

  @Remote getSystemSettings(): CrawlerSystemSettings { return this.ctx.siteCrawler.getSystemSettings() }
  @Remote saveSystemSettings(settings: CrawlerSystemSettings): Promise<CrawlerSystemSettings> {
    return this.ctx.siteCrawler.saveSystemSettings(crawlerSystemSettingsSchema.parse(settings))
  }

  @Remote queryLocalData(sql: string): Promise<LocalQueryResult> { return this.ctx.siteCrawler.queryLocalData(z.string().max(20000).parse(sql)) }
  @Remote readRewritePrompts(): RewritePromptSettings { return this.ctx.siteCrawler.readRewritePrompts() }

  /** Persist the rewrite prompt list and default selection together. */
  @Remote saveRewritePrompts(settings: RewritePromptSettings): Promise<RewritePromptSettings> {
    return this.ctx.siteCrawler.saveRewritePrompts(rewritePromptSettingsSchema.parse(settings))
  }

  /** Return destination categories from the selected target database. */
  @Remote listMysqlCategories(targetId: SyncTargetId): Promise<readonly MysqlCategory[]> { return this.ctx.siteCrawler.listMysqlCategories(targetId) }
  /** Save a synchronization task without starting it. */
  @Remote saveSyncTask(task: SyncTaskRecord): Promise<SyncTaskRecord> { return this.ctx.siteCrawler.saveSyncTask(syncTaskRecordSchema.parse(task)) }
  /** Delete a synchronization task and its logs. */
  @Remote deleteSyncTask(id: SyncTaskId): Promise<void> { return this.ctx.siteCrawler.deleteSyncTask(id) }
  /** Start one saved synchronization task. */
  @Remote startSyncTask(id: SyncTaskId): Promise<SyncTaskRecord> { return this.ctx.siteCrawler.startSyncTask(id) }
  /** Return one page of per-record synchronization logs. */
  /**
   * Read the latest synchronization outcome for the article.
   * @param articleId - Local article identifier.
   * @returns Recorded outcome and the associated target database.
   */
  @Remote getArticleSyncStatus(articleId: ArticleId): ArticleSyncStatus { return this.ctx.siteCrawler.getArticleSyncStatus(articleId) }
  @Remote listSyncLogsPage(taskId: SyncTaskId, page: number, pageSize: number): SyncLogPage { return this.ctx.siteCrawler.listSyncLogsPage(taskId, page, pageSize) }
}

export default SiteCrawlerRemote
