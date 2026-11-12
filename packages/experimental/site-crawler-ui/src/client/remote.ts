/** Client contribution for the Host's source-reflected Remote methods. */
import { z, type ZodType } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import type { RemoteResult, TypertRemoteCodecSpec } from '@deepseek-ai/dsh-typert-protocol'
import type {
  DetailSourceTestRequest, DetailSourceTestResult, ListSourceTestRequest, ListSourceTestResult, PythonRuleRunRequest, PythonRuleRunResult, RuleId, RulePage, RuleRecord, RuleRevisionRecord, RuleTestRequest, RuleTestResult, SiteId, SiteRecord,
  ArticleId, ArticlePage, ArticleDeleteResult, ResourcePage, TaskId, TaskRecord, ResourceRecord, ArticleRecord,
  SyncTargetId, SyncTargetRecord, SyncTargetSummary, FieldMappingId, FieldMappingRecord, MysqlColumn, SyncResult, SyncRunRecord,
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
}

export interface SiteCrawlerRemoteClient {
  snapshot(): Promise<RemoteResult<SiteCrawlerSnapshot>>
  saveSite(site: SiteRecord, expectedRevision: number | null): Promise<RemoteResult<SiteRecord>>
  deleteSite(id: SiteId, expectedRevision: number): Promise<RemoteResult<void>>
  saveRule(rule: RuleRecord, expectedRevision: number | null): Promise<RemoteResult<RuleRecord>>
  saveRuleConfiguration(rule: RuleRecord, configuration: RuleRevisionRecord): Promise<RemoteResult<RuleRecord>>
  listRulesPage(page: number, pageSize: number, siteId: SiteId | null): Promise<RemoteResult<RulePage>>
  saveRuleRevision(revision: RuleRevisionRecord): Promise<RemoteResult<RuleRevisionRecord>>
  deleteRule(id: RuleId, expectedRevision: number): Promise<RemoteResult<void>>
  saveTask(task: TaskRecord, expectedRevision: number | null): Promise<RemoteResult<TaskRecord>>
  deleteTask(id: TaskId): Promise<RemoteResult<void>>
  testRule(request: RuleTestRequest): Promise<RemoteResult<RuleTestResult>>
  testListSource(request: ListSourceTestRequest): Promise<RemoteResult<ListSourceTestResult>>
  testDetailSource(request: DetailSourceTestRequest): Promise<RemoteResult<DetailSourceTestResult>>
  runPythonRule(request: PythonRuleRunRequest): Promise<RemoteResult<PythonRuleRunResult>>
  startTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  pauseTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  cancelTask(id: TaskId, expectedRevision: number): Promise<RemoteResult<TaskRecord>>
  articlesFor(siteId: SiteId): Promise<RemoteResult<readonly ArticleRecord[]>>
  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string): Promise<RemoteResult<ArticlePage>>
  listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number): Promise<RemoteResult<ArticlePage>>
  deleteArticles(ids: readonly ArticleId[]): Promise<RemoteResult<number>>
  deleteArticlesWithImages(ids: readonly ArticleId[]): Promise<RemoteResult<ArticleDeleteResult>>
  clearTaskArticles(taskId: TaskId): Promise<RemoteResult<ArticleDeleteResult>>
  saveArticleRewrite(id: ArticleId, status: ArticleRecord['rewriteStatus'], content: string, prompt: string): Promise<RemoteResult<ArticleRecord>>
  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: ResourceRecord['kind'] | null, keyword: string): Promise<RemoteResult<ResourcePage>>
  saveSyncTarget(target: SyncTargetRecord): Promise<RemoteResult<SyncTargetSummary>>
  deleteSyncTarget(id: SyncTargetId): Promise<RemoteResult<void>>
  testSyncTarget(target: SyncTargetRecord): Promise<RemoteResult<readonly string[]>>
  listMysqlColumns(targetId: SyncTargetId, table: string): Promise<RemoteResult<readonly MysqlColumn[]>>
  saveFieldMapping(mapping: FieldMappingRecord): Promise<RemoteResult<FieldMappingRecord>>
  deleteFieldMapping(id: FieldMappingId): Promise<RemoteResult<void>>
  syncArticles(targetId: SyncTargetId): Promise<RemoteResult<SyncResult>>
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap { siteCrawler: SiteCrawlerRemoteClient }
}

function codec(symbol: string, schema: ZodType = z.json()): TypertRemoteCodecSpec {
  return { mode: 'strict', typeSymbol: symbol, create: () => schema }
}

const record = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#json')
const string = codec('@deepseek-ai/dsh-experimental-site-crawler-contract#id', z.string())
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
    'siteCrawler/saveSite': unary([parameter('site', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/deleteSite': unary([parameter('id', string), parameter('expectedRevision', number)], voidResult),
    'siteCrawler/saveRule': unary([parameter('rule', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/saveRuleConfiguration': unary([parameter('rule', record), parameter('configuration', record)]),
    'siteCrawler/listRulesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable()))]),
    'siteCrawler/saveRuleRevision': unary([parameter('revision', record)]),
    'siteCrawler/deleteRule': unary([parameter('id', string), parameter('expectedRevision', number)], voidResult),
    'siteCrawler/saveTask': unary([parameter('task', record), parameter('expectedRevision', nullableNumber)]),
    'siteCrawler/deleteTask': unary([parameter('id', string)], voidResult),
    'siteCrawler/testRule': unary([parameter('request', record)]),
    'siteCrawler/testListSource': unary([parameter('request', record)]),
    'siteCrawler/testDetailSource': unary([parameter('request', record)]),
    'siteCrawler/runPythonRule': unary([parameter('request', record)]),
    'siteCrawler/startTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/pauseTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/cancelTask': unary([parameter('id', string), parameter('expectedRevision', number)]),
    'siteCrawler/articlesFor': unary([parameter('siteId', string)]),
    'siteCrawler/listArticlesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable())), parameter('keyword', string)]),
    'siteCrawler/listTaskArticlesPage': unary([parameter('taskId', string), parameter('page', number), parameter('pageSize', number)]),
    'siteCrawler/deleteArticles': unary([parameter('ids', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#articleIds', z.array(z.string())))]),
    'siteCrawler/deleteArticlesWithImages': unary([parameter('ids', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#articleIdsWithImages', z.array(z.string())))]),
    'siteCrawler/clearTaskArticles': unary([parameter('taskId', string)]),
    'siteCrawler/saveArticleRewrite': unary([parameter('id', string), parameter('status', string), parameter('content', string), parameter('prompt', string)]),
    'siteCrawler/listResourcesPage': unary([parameter('page', number), parameter('pageSize', number), parameter('siteId', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableId', z.string().nullable())), parameter('kind', codec('@deepseek-ai/dsh-experimental-site-crawler-contract#nullableResourceKind', z.enum(['image', 'apk', 'xapk', 'json']).nullable())), parameter('keyword', string)]),
    'siteCrawler/saveSyncTarget': unary([parameter('target', record)]),
    'siteCrawler/deleteSyncTarget': unary([parameter('id', string)], voidResult),
    'siteCrawler/testSyncTarget': unary([parameter('target', record)]),
    'siteCrawler/listMysqlColumns': unary([parameter('targetId', string), parameter('table', string)]),
    'siteCrawler/saveFieldMapping': unary([parameter('mapping', record)]),
    'siteCrawler/deleteFieldMapping': unary([parameter('id', string)], voidResult),
    'siteCrawler/syncArticles': unary([parameter('targetId', string)]),
  },
}, z)
