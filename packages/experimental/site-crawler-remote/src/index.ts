/** Authenticated Remote surface for the site-crawler business capability. */
import { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  DetailSourceTestRequest, DetailSourceTestResult, ListSourceTestRequest, ListSourceTestResult, PythonRuleRunRequest, PythonRuleRunResult, RuleRecord, RuleRevisionRecord, RuleTestRequest, RuleTestResult,
  ArticleId, SiteId, SiteRecord, TaskId, TaskRecord,
  RuleId,
  SyncTargetId, FieldMappingId, SyncTargetRecord, FieldMappingRecord,
  ArticleDeleteResult, ArticlePage, ArticleRecord, MysqlColumn, ResourcePage, RulePage, SyncResult, SyncTargetSummary,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract/types'
import type { SiteCrawlerSnapshot } from './types.ts'
import { detailSourceTestRequestSchema, fieldMappingRecordSchema, listSourceTestRequestSchema, pythonRuleRunRequestSchema, ruleRecordSchema, ruleRevisionRecordSchema, ruleTestRequestSchema, siteRecordSchema, syncTargetRecordSchema, taskRecordSchema } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

export type { SiteCrawlerSnapshot } from './types.ts'

/** Site-crawler queries and commands exposed through the authenticated gateway. */
export class SiteCrawlerRemote extends TypertRemoteService {
  static inject = ['siteCrawler']

  /** @param ctx - Host carrying the crawler service. */
  constructor(ctx: Context) { super(ctx, 'siteCrawlerRemote', { namespace: 'siteCrawler' }) }

  /** @returns current durable dashboard state. */
  @Remote
  snapshot(): SiteCrawlerSnapshot {
    return {
      sites: this.ctx.siteCrawler.listSites(), rules: this.ctx.siteCrawler.listRules(),
      ruleRevisions: this.ctx.siteCrawler.listRuleRevisions(), tasks: this.ctx.siteCrawler.listTasks(),
      resources: this.ctx.siteCrawler.listResources(), articles: this.ctx.siteCrawler.listArticles(),
      syncTargets: this.ctx.siteCrawler.listSyncTargets(), fieldMappings: this.ctx.siteCrawler.listFieldMappings(), syncRuns: this.ctx.siteCrawler.listSyncRuns(),
    }
  }

  /** @returns one filtered page of persisted rules. */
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
  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string): ArticlePage {
    return this.ctx.siteCrawler.listArticlesPage(page, pageSize, siteId, keyword)
  }

  /** @returns one page of articles collected by a task. */
  @Remote listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number): ArticlePage { return this.ctx.siteCrawler.listTaskArticlesPage(taskId, page, pageSize) }

  /** @returns the number of deleted persisted articles. */
  @Remote
  deleteArticles(ids: readonly ArticleId[]): Promise<number> { return this.ctx.siteCrawler.deleteArticles(ids) }

  /** Delete articles and their local images; file failures do not roll back rows. */
  @Remote deleteArticlesWithImages(ids: readonly ArticleId[]): Promise<ArticleDeleteResult> { return this.ctx.siteCrawler.deleteArticlesWithImages(ids) }

  /** Clear every article collected by one task. */
  @Remote clearTaskArticles(taskId: TaskId): Promise<ArticleDeleteResult> { return this.ctx.siteCrawler.clearTaskArticles(taskId) }

  /** Persist one article's rewrite state and output. */
  @Remote saveArticleRewrite(id: ArticleId, status: 'raw' | 'rewriting' | 'done', content: string, prompt: string): Promise<ArticleRecord> { return this.ctx.siteCrawler.saveArticleRewrite(id, status, content, prompt) }

  /** @returns one filtered page of persisted resources. */
  @Remote
  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: 'image' | 'apk' | 'xapk' | 'json' | null, keyword: string): ResourcePage {
    return this.ctx.siteCrawler.listResourcesPage(page, pageSize, siteId, kind, keyword)
  }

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
}

export default SiteCrawlerRemote
