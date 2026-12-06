import type { ManagementPage } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
/** Client contribution for the Host's source-reflected Remote methods. */
import type { RewritePromptSettings } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { z, type ZodType } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import type { RemoteResult, TypertRemoteCodecSpec } from '@deepseek-ai/dsh-typert-protocol'
import type {
  FtpId, FtpConnection, FtpEntry, FtpSummary, AiRuleRequest, AiRuleResult, DetailSourceTestRequest, DetailSourceTestResult, ListSourceTestRequest, ListSourceTestResult, PythonRuleRunRequest, PythonRuleRunResult, RuleId, RulePage, RuleRecord, RuleRevisionRecord, RuleTestRequest, RuleTestResult, SiteId, SiteRecord,
  CrawlerSystemSettings, CrawlerOverview, LocalQueryResult, ArticleId, ArticleSyncStatus, ArticlePage, ArticleDeleteResult, ResourceId, ResourcePage, TaskId, TaskRecord, TaskRunId, ResourceRecord, ArticleRecord,
  SyncTargetId, SyncTargetRecord, SyncTargetSummary, FieldMappingId, FieldMappingRecord, MysqlCategory, MysqlColumn, SyncResult, SyncRunRecord, SyncTaskId, SyncTaskRecord, SyncLogPage, TaskRunRecord,
  TaskArticleQuery,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'

export interface SiteCrawlerSnapshot {
  readonly sites: readonly SiteRecord[]
  readonly rules: readonly RuleRecord[]
  readonly ruleRevisions: readonly RuleRevisionRecord[]
  readonly tasks: readonly TaskRecord[]
  readonly resources: readonly ResourceRecord[]
  readonly articles: readonly ArticleRecord[]
  readonly syncTargets: readonly SyncTargetSummary[]
  readonly fieldMappings: readonly FieldMappingRecord[]
  readonly syncRuns: readonly SyncRunRecord[]
  readonly taskRuns: readonly TaskRunRecord[]
  readonly syncTasks: readonly SyncTaskRecord[]
}

export interface SiteCrawlerRemoteClient {
  retryTaskImages(id: TaskId): Promise<RemoteResult<void>>
  listFtpConnections(): Promise<RemoteResult<FtpSummary[]>>
  saveFtpConnection(connection: FtpConnection): Promise<RemoteResult<FtpSummary>>
  deleteFtpConnection(id: FtpId): Promise<RemoteResult<void>>
  testFtpConnection(connection: FtpConnection): Promise<RemoteResult<void>>
  browseFtpDirectory(id: FtpId, path: string[]): Promise<RemoteResult<FtpEntry[]>>
  getSystemSettings(): Promise<RemoteResult<CrawlerSystemSettings>>
  saveSystemSettings(settings: CrawlerSystemSettings): Promise<RemoteResult<CrawlerSystemSettings>>
  getOverview(timeZone: string): Promise<RemoteResult<CrawlerOverview>>
  queryLocalData(sql: string): Promise<RemoteResult<LocalQueryResult>>
  readRewritePrompts(): Promise<RemoteResult<RewritePromptSettings>>
  saveRewritePrompts(settings: RewritePromptSettings): Promise<RemoteResult<RewritePromptSettings>>
  pageSnapshot(page: string): Promise<RemoteResult<SiteCrawlerSnapshot>>
  snapshot(): Promise<RemoteResult<SiteCrawlerSnapshot>>
  saveSite(site: SiteRecord, expectedRevision: number | null): Promise<RemoteResult<SiteRecord>>
  deleteSite(id: SiteId, expectedRevision: number): Promise<RemoteResult<void>>
  saveRule(rule: RuleRecord, expectedRevision: number | null): Promise<RemoteResult<RuleRecord>>
  saveRuleConfiguration(rule: RuleRecord, configuration: RuleRevisionRecord): Promise<RemoteResult<RuleRecord>>
  listManagementPage(kind: string, page: number, pageSize: number, siteId: string, keyword: string, status: string): Promise<RemoteResult<ManagementPage>>
  listRulesPage(page: number, pageSize: number, siteId: SiteId | null): Promise<RemoteResult<RulePage>>
  saveRuleRevision(revision: RuleRevisionRecord): Promise<RemoteResult<RuleRevisionRecord>>
  deleteRule(id: RuleId, expectedRevision: number): Promise<RemoteResult<void>>
  saveTask(task: TaskRecord, expectedRevision: number | null): Promise<RemoteResult<TaskRecord>>
  deleteTask(id: TaskId): Promise<RemoteResult<void>>
  testRule(request: RuleTestRequest): Promise<RemoteResult<RuleTestResult>>
  testListSource(request: ListSourceTestRequest): Promise<RemoteResult<ListSourceTestResult>>
  testDetailSource(request: DetailSourceTestRequest): Promise<RemoteResult<DetailSourceTestResult>>
  buildAiRule(request: AiRuleRequest): Promise<RemoteResult<AiRuleResult>>
  runPythonRule(request: PythonRuleRunRequest): Promise<RemoteResult<PythonRuleRunResult>>
  startTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  pauseTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  cancelTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  articlesFor(siteId: SiteId): Promise<RemoteResult<readonly ArticleRecord[]>>
  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string, contentStatus: TaskArticleQuery['contentStatus'], rewriteStatus: string): Promise<RemoteResult<ArticlePage>>
  listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number, query: TaskArticleQuery): Promise<RemoteResult<ArticlePage>>
  listRunArticles(runId: TaskRunId): Promise<RemoteResult<readonly ArticleRecord[]>>
  deleteArticles(ids: readonly ArticleId[]): Promise<RemoteResult<number>>
  deleteArticlesWithImages(ids: readonly ArticleId[]): Promise<RemoteResult<ArticleDeleteResult>>
  clearCollectedData(): Promise<RemoteResult<void>>
  clearTaskArticles(taskId: TaskId, deleteFiles: boolean): Promise<RemoteResult<ArticleDeleteResult>>
  rewriteArticle(id: ArticleId, promptId: string, contentType: 'software' | 'game'): Promise<RemoteResult<ArticleRecord>>
  readResourceImage(id: ResourceId): Promise<RemoteResult<string>>
  openResourceDirectory(id: ResourceId): Promise<RemoteResult<void>>
  deleteResource(id: ResourceId): Promise<RemoteResult<void>>
  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: ResourceRecord['kind'] | null, keyword: string): Promise<RemoteResult<ResourcePage>>
  saveSyncTarget(target: SyncTargetRecord): Promise<RemoteResult<SyncTargetSummary>>
  deleteSyncTarget(id: SyncTargetId): Promise<RemoteResult<void>>
  testSyncTarget(target: SyncTargetRecord): Promise<RemoteResult<readonly string[]>>
  listMysqlColumns(targetId: SyncTargetId, table: string): Promise<RemoteResult<readonly MysqlColumn[]>>
  saveFieldMapping(mapping: FieldMappingRecord): Promise<RemoteResult<FieldMappingRecord>>
  deleteFieldMapping(id: FieldMappingId): Promise<RemoteResult<void>>
  syncArticles(targetId: SyncTargetId): Promise<RemoteResult<SyncResult>>
  listMysqlCategories(targetId: SyncTargetId): Promise<RemoteResult<readonly MysqlCategory[]>>
  saveSyncTask(task: SyncTaskRecord): Promise<RemoteResult<SyncTaskRecord>>
  deleteSyncTask(id: SyncTaskId): Promise<RemoteResult<void>>
  startSyncTask(id: SyncTaskId): Promise<RemoteResult<SyncTaskRecord>>
  getArticleSyncStatus(articleId: ArticleId): Promise<RemoteResult<ArticleSyncStatus>>
  listSyncLogsPage(taskId: SyncTaskId, page: number, pageSize: number): Promise<RemoteResult<SyncLogPage>>
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap { siteCrawler: SiteCrawlerRemoteClient }
}

function codec(symbol: string, schema: ZodType = z.json()): TypertRemoteCodecSpec {
  return { mode: 'strict', typeSymbol: symbol, create: () => schema }
}

const record = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#json')
const string = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#id', z.string())
const boolean = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#boolean', z.boolean())
const taskArticleQuery = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#TaskArticleQuery', z.object({
  keyword: z.string(),
  contentStatus: z.enum(['all', 'collected', 'failed', 'filtered']),
  imageStatus: z.enum(['all', 'failed', 'pending', 'done', 'none']),
}))
const number = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#revision', z.number().int().nonnegative())
const nullableNumber = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#expectedRevision', z.number().int().nonnegative().nullable())
const voidResult = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#void', z.void())
const parameter = (name: string, value: TypertRemoteCodecSpec) => ({
  name, source: 'json' as const, codec: value, strictCodec: value,
})
const unary = (parameters: readonly ReturnType<typeof parameter>[], result = record) => ({
  service: 'siteCrawlerRemote', invocation: { kind: 'direct' as const }, parameters, result,
})

/** Runtime parsers and named-argument mapping mounted by this UI package. */
export const siteCrawlerRemote = createTypertRemoteInfo({
  package: '@deepseek-ai/dsh-experimental-site-crawler-remote',
  methods: {
    'siteCrawler/snapshot': unary([]),
    'siteCrawler/pageSnapshot': unary([parameter('page', string)]),
    'siteCrawler/retryTaskImages': unary([parameter('id', string)], voidResult),
    'siteCrawler/listFtpConnections': unary([]),
    'siteCrawler/saveFtpConnection': unary([parameter('connection', record)]),
    'siteCrawler/deleteFtpConnection': unary([parameter('id', string)], voidResult),
    'siteCrawler/testFtpConnection': unary([parameter('connection', record)], voidResult),
    'siteCrawler/browseFtpDirectory': unary([parameter('id', string), parameter('path', record)]),
    'siteCrawler/getSystemSettings': unary([]),
    'siteCrawler/saveSystemSettings': unary([parameter('settings', record)]),
    'siteCrawler/getOverview': unary([parameter('timeZone', string)]),
    'siteCrawler/queryLocalData': unary([parameter('sql', string)]),
    'siteCrawler/readRewritePrompts': unary([]),
    'siteCrawler/saveRewritePrompts': unary([parameter('settings', record)]),
    'siteCrawler/saveSite': unary([parameter('site', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/deleteSite': unary([parameter('id', string), parameter('expectedRevision', number)], voidResult),
    'siteCrawler/saveRule': unary([parameter('rule', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/saveRuleConfiguration': unary([parameter('rule', record), parameter('configuration', record)]),
    'siteCrawler/listManagementPage': unary([parameter('kind', string), parameter('page', number), parameter('pageSize', number), parameter('siteId', string), parameter('keyword', string), parameter('status', string)]),
    'siteCrawler/listRulesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable()))]),
    'siteCrawler/saveRuleRevision': unary([parameter('revision', record)]),
    'siteCrawler/deleteRule': unary([parameter('id', string), parameter('expectedRevision', number)], voidResult),
    'siteCrawler/saveTask': unary([parameter('task', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/deleteTask': unary([parameter('id', string)], voidResult),
    'siteCrawler/testRule': unary([parameter('request', record)]),
    'siteCrawler/testListSource': unary([parameter('request', record)]),
    'siteCrawler/testDetailSource': unary([parameter('request', record)]),
    'siteCrawler/buildAiRule': unary([parameter('request', record)]),
    'siteCrawler/runPythonRule': unary([parameter('request', record)]),
    'siteCrawler/startTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/pauseTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/cancelTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/articlesFor': unary([parameter('siteId', string)]),
    'siteCrawler/listArticlesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable())), parameter('keyword', string), parameter('contentStatus', string), parameter('rewriteStatus', string)]),
    'siteCrawler/listTaskArticlesPage': unary([parameter('taskId', string), parameter('page', number), parameter('pageSize', number), parameter('query', taskArticleQuery)]),
    'siteCrawler/listRunArticles': unary([parameter('runId', string)]),
    'siteCrawler/deleteArticles': unary([parameter('ids', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#articleIds', z.array(z.string())))]),
    'siteCrawler/deleteArticlesWithImages': unary([parameter('ids', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#articleIdsWithImages', z.array(z.string())))]),
    'siteCrawler/clearCollectedData': unary([], voidResult),
    'siteCrawler/clearTaskArticles': unary([parameter('taskId', string), parameter('deleteFiles', boolean)]),
    'siteCrawler/rewriteArticle': unary([parameter('id', string), parameter('promptId', string), parameter('contentType', string)]),
    'siteCrawler/readResourceImage': unary([parameter('id', string)], string),
    'siteCrawler/openResourceDirectory': unary([parameter('id', string)], voidResult),
    'siteCrawler/deleteResource': unary([parameter('id', string)], voidResult),
    'siteCrawler/listResourcesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable())), parameter('kind', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableResourceKind', z.enum(['image', 'apk', 'xapk', 'json']).nullable())), parameter('keyword', string)]),
    'siteCrawler/saveSyncTarget': unary([parameter('target', record)]),
    'siteCrawler/deleteSyncTarget': unary([parameter('id', string)], voidResult),
    'siteCrawler/testSyncTarget': unary([parameter('target', record)]),
    'siteCrawler/listMysqlColumns': unary([parameter('targetId', string), parameter('table', string)]),
    'siteCrawler/saveFieldMapping': unary([parameter('mapping', record)]),
    'siteCrawler/deleteFieldMapping': unary([parameter('id', string)], voidResult),
    'siteCrawler/syncArticles': unary([parameter('targetId', string)]),
    'siteCrawler/listMysqlCategories': unary([parameter('targetId', string)]),
    'siteCrawler/saveSyncTask': unary([parameter('task', record)]),
    'siteCrawler/deleteSyncTask': unary([parameter('id', string)], voidResult),
    'siteCrawler/startSyncTask': unary([parameter('id', string)]),
    'siteCrawler/getArticleSyncStatus': unary([parameter('articleId', string)]),
    'siteCrawler/listSyncLogsPage': unary([parameter('taskId', string), parameter('page', number), parameter('pageSize', number)]),
  },
}, z)
