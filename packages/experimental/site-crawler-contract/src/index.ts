/** Public contracts shared by site-crawler providers and consumers. */
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import '@deepseek-ai/cordis'
import { z } from 'zod'

/** Current wire and persistence declaration generation. */
export const SITE_CRAWLER_CONTRACT_VERSION = 1

export type SiteId = Branded<'SiteId'>
export type RuleId = Branded<'RuleId'>
export type RuleRevisionId = Branded<'RuleRevisionId'>
export type TaskId = Branded<'TaskId'>
export type TaskRunId = Branded<'TaskRunId'>
export type CrawlRequestId = Branded<'CrawlRequestId'>
export type ResourceId = Branded<'ResourceId'>
export type ArticleId = Branded<'ArticleId'>
export type SyncTargetId = Branded<'SyncTargetId'>
export type FieldMappingId = Branded<'FieldMappingId'>
export type SyncRunId = Branded<'SyncRunId'>
export type SyncTaskId = Branded<'SyncTaskId'>
export type SyncLogId = Branded<'SyncLogId'>

export const SiteId = (value: string): SiteId => brandString<SiteId>(value)
export const RuleId = (value: string): RuleId => brandString<RuleId>(value)
export const RuleRevisionId = (value: string): RuleRevisionId => brandString<RuleRevisionId>(value)
export const TaskId = (value: string): TaskId => brandString<TaskId>(value)
export const TaskRunId = (value: string): TaskRunId => brandString<TaskRunId>(value)
export const CrawlRequestId = (value: string): CrawlRequestId => brandString<CrawlRequestId>(value)
export const ResourceId = (value: string): ResourceId => brandString<ResourceId>(value)
export const ArticleId = (value: string): ArticleId => brandString<ArticleId>(value)
export const SyncTargetId = (value: string): SyncTargetId => brandString<SyncTargetId>(value)
export const FieldMappingId = (value: string): FieldMappingId => brandString<FieldMappingId>(value)
export const SyncRunId = (value: string): SyncRunId => brandString<SyncRunId>(value)
export const SyncTaskId = (value: string): SyncTaskId => brandString<SyncTaskId>(value)
export const SyncLogId = (value: string): SyncLogId => brandString<SyncLogId>(value)

const httpUrl = z.url().refine((value) => {
  const protocol = new URL(value).protocol
  return protocol === 'http:' || protocol === 'https:'
}, 'URL must use HTTP or HTTPS')

const selectorSchema = z.object({
  selector: z.string().trim().min(1).max(512),
  attribute: z.string().trim().min(1).max(128).optional(),
  multiple: z.boolean().default(false),
  required: z.boolean().default(false),
}).strict()

const resourceSelectorSchema = selectorSchema.extend({
  kind: z.enum(['image', 'apk', 'xapk', 'json']),
  pathTemplate: z.string().trim().min(1).max(1024).default('{siteId}/{runId}/{kind}/{filename}'),
}).strict()

/** Declarative extraction rule that never contains executable code. */
export const crawlRuleSchema = z.object({
  version: z.literal(SITE_CRAWLER_CONTRACT_VERSION),
  mode: z.enum(['http', 'browser', 'auto']),
  list: z.object({
    urlTemplate: z.string().trim().min(1).max(2048).refine((value) => value.includes('{page}'), 'List URL must contain {page}'),
    itemSelector: z.string().trim().min(1).max(512),
    link: selectorSchema.extend({ required: z.literal(true) }),
    title: selectorSchema.optional(),
    thumbnail: selectorSchema.optional(),
  }).strict(),
  detail: z.object({
    sampleUrl: httpUrl,
    contentType: z.enum(['software', 'game']).optional(),
    fields: z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), selectorSchema).refine(
      (fields) => Object.values(fields).some((field) => field.required),
      'At least one detail field must be required',
    ),
    resources: z.array(resourceSelectorSchema).max(32).default([]),
  }).strict(),
  interaction: z.object({
    waitForSelector: z.string().trim().min(1).max(512).optional(),
  }).strict().optional(),
}).strict()

export type CrawlRule = z.infer<typeof crawlRuleSchema>

/** Parse and validate a declarative crawl rule at an untrusted boundary. */
export function parseCrawlRule(value: unknown): CrawlRule {
  return crawlRuleSchema.parse(value)
}

export const taskStatuses = [
  'queued', 'running', 'pausing', 'paused', 'cancelling', 'cancelled', 'failed', 'completed', 'interrupted',
] as const
export type TaskStatus = (typeof taskStatuses)[number]

const allowedTaskTransitions: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  queued: ['running', 'cancelling', 'cancelled'],
  running: ['pausing', 'cancelling', 'failed', 'completed', 'interrupted'],
  pausing: ['paused', 'failed', 'interrupted'],
  paused: ['queued', 'cancelling', 'cancelled'],
  cancelling: ['cancelled', 'failed', 'interrupted'],
  cancelled: [],
  failed: ['queued'],
  completed: [],
  interrupted: ['queued', 'cancelling', 'cancelled'],
}

/** Whether the task owner permits a status transition. */
export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return allowedTaskTransitions[from].includes(to)
}

/** A persisted source site. */
export interface SiteRecord {
  readonly id: SiteId
  readonly revision: number
  readonly name: string
  readonly baseUrl: string
  /** Exact additional hostnames permitted for page and asset requests. */
  readonly allowedHosts: readonly string[]
  readonly notes: string
  readonly enabled: boolean
  readonly watermarkDataUrl?: string | undefined
  readonly watermarkName?: string | undefined
  readonly watermarkPosition?: 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br' | undefined
  readonly createdAt: string
  readonly updatedAt: string
}

/** A named rule whose immutable revisions retain tested history. */
export interface RuleRecord {
  readonly id: RuleId
  readonly siteId: SiteId
  readonly revision: number
  readonly name: string
  readonly activeRevisionId: RuleRevisionId | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RuleRevisionRecord {
  readonly id: RuleRevisionId
  readonly ruleId: RuleId
  readonly number: number
  readonly rule: CrawlRule
  readonly pythonCode?: string | undefined
  readonly testedAt: string | null
  readonly createdAt: string
}

/** One page of rule headers with their active immutable revision. */
export interface RulePage {
  readonly items: readonly { readonly rule: RuleRecord; readonly activeRevision: RuleRevisionRecord | null }[]
  readonly page: number
  readonly pageSize: number
  readonly total: number
}

export interface TaskRecord {
  readonly id: TaskId
  readonly siteId: SiteId
  readonly listRuleId: RuleId
  readonly detailRuleId: RuleId
  readonly revision: number
  readonly name: string
  readonly startPage: number
  readonly endPage: number
  /** Absolute task-specific root for downloaded assets; empty uses the engine default. */
  readonly storageRoot: string
  readonly watermark?: boolean | undefined
  readonly status: TaskStatus
  readonly collected: number
  readonly total: number
  readonly skipped: number
  readonly createdAt: string
  readonly updatedAt: string
}

const timestampSchema = z.string().datetime({ offset: true })
const revisionSchema = z.number().int().nonnegative()

/** Runtime schema for site records crossing Remote and persistence boundaries. */
export const siteRecordSchema: z.ZodType<SiteRecord> = z.object({
  id: z.string().min(1).transform(SiteId), revision: revisionSchema, name: z.string().trim().min(1).max(200),
  baseUrl: httpUrl, allowedHosts: z.array(z.string().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i)).max(64).readonly(),
  notes: z.string().max(10_000), enabled: z.boolean(),
  watermarkDataUrl: z.string().max(2_000_000).optional(), watermarkName: z.string().max(255).optional(),
  watermarkPosition: z.enum(['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br']).optional(),
  createdAt: timestampSchema, updatedAt: timestampSchema,
}).strict()

/** Runtime schema for rule headers crossing Remote and persistence boundaries. */
export const ruleRecordSchema: z.ZodType<RuleRecord> = z.object({
  id: z.string().min(1).transform(RuleId), siteId: z.string().min(1).transform(SiteId), revision: revisionSchema,
  name: z.string().trim().min(1).max(200), activeRevisionId: z.string().min(1).transform(RuleRevisionId).nullable(),
  createdAt: timestampSchema, updatedAt: timestampSchema,
}).strict()

/** Runtime schema for immutable rule revisions. */
export const ruleRevisionRecordSchema: z.ZodType<RuleRevisionRecord> = z.object({
  id: z.string().min(1).transform(RuleRevisionId), ruleId: z.string().min(1).transform(RuleId),
  number: z.number().int().positive(), rule: crawlRuleSchema, pythonCode: z.string().max(256_000).optional(), testedAt: timestampSchema.nullable(), createdAt: timestampSchema,
}).strict()

/** Runtime schema for task records crossing Remote and persistence boundaries. */
export const taskRecordSchema: z.ZodType<TaskRecord> = z.object({
  id: z.string().min(1).transform(TaskId), siteId: z.string().min(1).transform(SiteId),
  listRuleId: z.string().min(1).transform(RuleId), detailRuleId: z.string().min(1).transform(RuleId), revision: revisionSchema,
  name: z.string().trim().min(1).max(200), startPage: z.number().int().positive(), endPage: z.number().int().positive(),
  storageRoot: z.string().max(4096).default(''),
  watermark: z.boolean().optional(),
  status: z.enum(taskStatuses), createdAt: timestampSchema, updatedAt: timestampSchema,
  collected: z.number().int().nonnegative().default(0), total: z.number().int().nonnegative().default(0), skipped: z.number().int().nonnegative().default(0),
}).strict()

export interface TaskRunRecord {
  readonly id: TaskRunId
  readonly taskId: TaskId
  readonly attempt: number
  readonly status: TaskStatus
  readonly startedAt: string
  readonly finishedAt: string | null
  readonly failure: CrawlerFailure | null
}

export interface CrawlRequestRecord {
  readonly id: CrawlRequestId
  readonly runId: TaskRunId
  readonly url: string
  readonly kind: 'list' | 'detail' | 'download'
  readonly status: 'pending' | 'running' | 'completed' | 'failed'
  readonly attempts: number
  readonly updatedAt: string
}

export interface ResourceRecord {
  readonly watermarked?: boolean | undefined
  readonly id: ResourceId
  readonly runId: TaskRunId
  readonly siteId: SiteId
  readonly kind: 'image' | 'apk' | 'xapk' | 'json'
  readonly sourceUrl: string
  /** Detail page that contained this resource. */
  readonly detailUrl: string
  readonly relativePath: string
  /** Absolute root used to resolve the relative local path. */
  readonly storageRoot: string
  readonly sizeBytes: number
  readonly sha256: string
  readonly createdAt: string
}

/** One filtered page of persisted resource records. */
export interface ResourcePage {
  readonly items: readonly ResourceRecord[]
  readonly page: number
  readonly pageSize: number
  readonly total: number
}

/** Persisted image work travels with its article. */
export const crawlerImageJobSchema = z.object({
  url: z.url(),
  relativePath: z.string().min(1),
  storageRoot: z.string().min(1),
  status: z.enum(['pending', 'done', 'failed']),
  error: z.string().optional(),
}).strict()
export type CrawlerImageJob = z.infer<typeof crawlerImageJobSchema>

export interface ArticleRecord {
  readonly images?: readonly CrawlerImageJob[] | undefined
  readonly id: ArticleId
  readonly taskId: TaskId | null
  readonly runId: TaskRunId | null
  readonly siteId: SiteId
  readonly sourceUrl: string
  readonly title: string
  readonly fields: Readonly<Record<string, string | readonly string[]>>
  readonly rewriteStatus: 'raw' | 'rewriting' | 'done'
  readonly rewrittenContent: string
  readonly rewritePrompt: string
  readonly createdAt: string
}

/** Outcome of deleting collected rows and their local image files. */
export interface ArticleDeleteResult {
  readonly deletedArticles: number
  readonly deletedResources: number
  readonly failedImages: number
}

/** One filtered page of persisted article records. */
export interface ArticlePage {
  readonly items: readonly ArticleRecord[]
  readonly page: number
  readonly pageSize: number
  readonly total: number
}

/** MySQL 5.7 destination persisted locally; password never crosses query responses. */
export interface SyncTargetRecord {
  readonly id: SyncTargetId
  readonly name: string
  readonly host: string
  readonly port: number
  readonly database: string
  readonly username: string
  readonly password: string
  /** Public HTTP(S) origin serving downloaded images. */
  readonly imageOrigin?: string | undefined
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SyncTargetSummary extends Omit<SyncTargetRecord, 'password'> {
  readonly hasPassword: boolean
}

export interface FieldMappingRecord {
  readonly id: FieldMappingId
  readonly targetId: SyncTargetId
  readonly table: string
  readonly fields: Readonly<Record<string, string>>
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SyncRunRecord {
  readonly id: SyncRunId
  readonly targetId: SyncTargetId
  readonly status: 'completed' | 'partial' | 'failed'
  readonly inserted: number
  readonly failed: number
  readonly detail: string
  readonly createdAt: string
}

export interface MysqlCategory {
  readonly id: number
  readonly name: string
  readonly parentId: number
}

export type SyncTaskScope =
  | { readonly mode: 'batch'; readonly runId: TaskRunId }
  | { readonly mode: 'fixed'; readonly articleIds: readonly ArticleId[] }

export interface SyncCategoryMapping {
  readonly sourceCategory: string
  readonly targetCategoryId: number
  readonly targetCategoryName: string
}

export interface SyncTaskRecord {
  readonly id: SyncTaskId
  readonly name: string
  readonly targetId: SyncTargetId
  readonly scope: SyncTaskScope
  readonly categoryId: number
  readonly categoryName: string
  readonly categoryMappings?: readonly SyncCategoryMapping[] | undefined
  readonly status: 'queued' | 'running' | 'completed' | 'partial' | 'failed'
  readonly total: number
  readonly processed: number
  readonly succeeded: number
  readonly failed: number
  readonly skipped: number
  readonly detail: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly startedAt: string | null
  readonly finishedAt: string | null
}

export interface SyncLogRecord {
  readonly id: SyncLogId
  readonly taskId: SyncTaskId
  readonly articleId: ArticleId
  readonly title: string
  readonly sourceUrl: string
  readonly categoryId: number
  readonly contentId: number | null
  readonly status: 'succeeded' | 'failed' | 'skipped'
  readonly detail: string
  readonly createdAt: string
}

/** Latest recorded synchronization outcome for an article. */
export interface ArticleSyncStatus {
  readonly status: 'succeeded' | 'failed' | 'unsynced'
  readonly database: string | null
}

/** Operational totals and recent activity for the collection overview. */
export interface CrawlerOverview {
  readonly trend: readonly { readonly date: string; readonly count: number }[]
  readonly pendingRewrite: number
  readonly todaySyncFailures: number
  readonly running: readonly { readonly id: string; readonly name: string; readonly kind: 'crawl' | 'sync'; readonly processed: number; readonly total: number }[]
  readonly failures: readonly { readonly id: string; readonly name: string; readonly kind: 'crawl' | 'sync'; readonly detail: string; readonly at: string }[]
}

export interface LocalQueryResult {
  readonly columns: readonly string[]
  readonly rows: readonly (readonly (string | number | null)[])[]
  readonly truncated: boolean
}

export interface SyncLogPage {
  readonly items: readonly SyncLogRecord[]
  readonly page: number
  readonly pageSize: number
  readonly total: number
}

export const rewritePromptSettingsSchema = z.object({
  prompts: z.array(z.object({
    id: z.uuid(), name: z.string().trim().min(1).max(200),
    content: z.string().max(100_000).refine(value => value.includes('{content}')),
    createdAt: z.string().min(1),
    type: z.enum(['software', 'game']).default('software'),
  }).strip()).max(1000),
  activeId: z.string().optional(),
}).strict().transform(({ prompts }) => ({ prompts })).refine(settings =>
  new Set(settings.prompts.map(prompt => prompt.id)).size === settings.prompts.length,
)
export type RewritePromptSettings = z.infer<typeof rewritePromptSettingsSchema>

export interface MysqlColumn { readonly name: string; readonly type: string; readonly comment: string; readonly nullable: boolean; readonly defaultValue: string | null }
export interface SyncResult { readonly run: SyncRunRecord }

export const syncTargetRecordSchema: z.ZodType<SyncTargetRecord> = z.object({
  id: z.string().min(1).transform(SyncTargetId), name: z.string().trim().min(1).max(200),
  host: z.string().trim().min(1).max(253), port: z.number().int().min(1).max(65535),
  database: z.string().regex(/^[A-Za-z0-9_$-]{1,64}$/), username: z.string().min(1).max(128), password: z.string().max(4096),
  imageOrigin: z.string().trim().max(2048).optional().refine(value => {
    if (value === undefined) return true
    const url = URL.parse(value)
    return url !== null && (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash
  }, '请输入有效的 HTTP 或 HTTPS 图片域名，例如 https://pic.example.com'),
  createdAt: timestampSchema, updatedAt: timestampSchema,
}).strict()

export const fieldMappingRecordSchema: z.ZodType<FieldMappingRecord> = z.object({
  id: z.string().min(1).transform(FieldMappingId), targetId: z.string().min(1).transform(SyncTargetId),
  table: z.string().regex(/^[A-Za-z0-9_$-]{1,64}$/),
  fields: z.record(z.string().regex(/^[A-Za-z0-9_$-]{1,64}$/), z.string().min(1).max(128)),
  createdAt: timestampSchema, updatedAt: timestampSchema,
}).strict()

export const syncTaskRecordSchema: z.ZodType<SyncTaskRecord> = z.object({
  id: z.string().min(1).transform(SyncTaskId), name: z.string().trim().min(1).max(200),
  targetId: z.string().min(1).transform(SyncTargetId),
  scope: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('batch'), runId: z.string().min(1).transform(TaskRunId) }).strict(),
    z.object({ mode: z.literal('fixed'), articleIds: z.array(z.string().min(1).transform(ArticleId)).min(1).max(100_000).readonly() }).strict(),
  ]),
  categoryId: z.number().int().positive(), categoryName: z.string().min(1).max(200),
  categoryMappings: z.array(z.object({
    sourceCategory: z.string().min(1).max(200), targetCategoryId: z.number().int().positive(), targetCategoryName: z.string().min(1).max(200),
  }).strict()).min(1).max(10_000).readonly().optional(),
  status: z.enum(['queued', 'running', 'completed', 'partial', 'failed']),
  total: z.number().int().nonnegative(), processed: z.number().int().nonnegative(), succeeded: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(), skipped: z.number().int().nonnegative(), detail: z.string().max(4096),
  createdAt: timestampSchema, updatedAt: timestampSchema, startedAt: timestampSchema.nullable(), finishedAt: timestampSchema.nullable(),
}).strict()

export type CrawlerFailure =
  | { readonly kind: 'configuration'; readonly code: string; readonly detail: string }
  | { readonly kind: 'policy'; readonly code: string; readonly detail: string }
  | { readonly kind: 'navigation'; readonly code: string; readonly detail: string; readonly retryable: boolean }
  | { readonly kind: 'extraction'; readonly code: string; readonly detail: string }
  | { readonly kind: 'download'; readonly code: string; readonly detail: string; readonly retryable: boolean }
  | { readonly kind: 'persistence'; readonly code: string; readonly detail: string; readonly state: 'unchanged' | 'unknown' }
  | { readonly kind: 'cancelled'; readonly code: 'cancelled'; readonly detail: string }
  | { readonly kind: 'provider-unavailable'; readonly code: string; readonly detail: string }

export interface RuleTestRequest {
  readonly site: SiteRecord
  readonly rule: CrawlRule
  readonly page: number
}

/** Runtime schema for bounded rule previews. */
export const ruleTestRequestSchema: z.ZodType<RuleTestRequest> = z.object({
  site: siteRecordSchema,
  rule: crawlRuleSchema,
  page: z.number().int().positive().max(1_000_000),
}).strict()

export interface RuleTestResult {
  readonly engine: 'http' | 'browser'
  readonly listItems: readonly Readonly<Record<string, string | readonly string[]>>[]
  readonly detail: Readonly<Record<string, string | readonly string[]>>
}

export interface ListSourceTestRequest {
  readonly site: SiteRecord
  readonly type: 'api' | 'click'
  readonly url: string
  readonly page: number
}

export const listSourceTestRequestSchema: z.ZodType<ListSourceTestRequest> = z.object({
  site: siteRecordSchema,
  type: z.enum(['api', 'click']),
  url: z.string().trim().min(1).max(2048),
  page: z.number().int().positive().max(1_000_000),
}).strict()

export interface ListSourceTestResult {
  readonly items: readonly { readonly title: string; readonly url: string }[]
  readonly detected: { readonly arrayPath: string; readonly titleField: string; readonly urlField: string }
}

export const detailFieldNames = [
  'title', 'seokeyword', 'apptitle', 'thumb', 'keywords', 'contenturl', 'apkname', 'apkpgname',
  'md5value', 'product', 'version', 'filesize', 'byteType', 'bah', 'catType', 'photos', 'content',
] as const
export type DetailFieldName = (typeof detailFieldNames)[number]
export type DetailSourceFields = Readonly<Record<DetailFieldName, string>>

export interface DetailSourceTestRequest {
  readonly site: SiteRecord
  readonly url: string
}

export const detailSourceTestRequestSchema: z.ZodType<DetailSourceTestRequest> = z.object({
  site: siteRecordSchema,
  url: httpUrl,
}).strict()

export interface DetailSourceTestResult {
  readonly fields: DetailSourceFields
}

/** One bounded execution of generated or edited Python rule code. */
export interface PythonRuleRunRequest {
  readonly code: string
  readonly ruleType: 'list' | 'detail'
  readonly argument: string
  readonly timeoutMs: number
}

/** Runtime schema for untrusted Python rule execution requests. */
export const pythonRuleRunRequestSchema: z.ZodType<PythonRuleRunRequest> = z.object({
  code: z.string().min(1).max(256_000),
  ruleType: z.enum(['list', 'detail']),
  argument: z.string().max(2048),
  timeoutMs: z.number().int().min(1_000).max(60_000),
}).strict()

/** Independent process facts and bounded output from a Python rule run. */
export interface PythonRuleRunResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly durationMs: number
  readonly stdoutTruncated: boolean
  readonly stderrTruncated: boolean
}

/** Request limits used by new collection runs. */
export const crawlerRequestTimeoutSchema = z.number().int().min(5).max(300)
export const defaultCrawlerRequestTimeout = 30
export const crawlerRequestRateSchema = z.number().int().min(1).max(600)
export const defaultCrawlerRequestRate = 30

/** Page request interval and per-request deadline, both in seconds. */
export const crawlerSystemSettingsSchema = z.object({
  requestIntervalSeconds: z.union([z.literal(-1), z.number().min(0.1).max(60)]),
  requestTimeoutSeconds: crawlerRequestTimeoutSchema,
  detailConcurrency: z.number().int().min(0).max(6).default(0),
  imageConcurrency: z.number().int().min(0).max(4).default(0),
}).strict()
export type CrawlerSystemSettings = z.infer<typeof crawlerSystemSettingsSchema>

export interface EngineRunRequest {
  readonly requestTimeoutSeconds?: number
  readonly requestIntervalSeconds?: number
  readonly task: TaskRecord
  readonly run: TaskRunRecord
  readonly site: SiteRecord
  readonly rule: CrawlRule
  readonly signal: AbortSignal
  readonly shouldSkipArticle: (sourceUrl: string) => boolean
  readonly onProgress: (discovered: number, processed: number, skipped: number) => Promise<void>
  readonly onArticle: (article: EngineArticle) => Promise<void>
  readonly onResource: (resource: EngineResource) => Promise<void>
}

/** One normalized article produced by a provider before Host persistence. */
export interface EngineArticle {
  readonly images?: readonly CrawlerImageJob[] | undefined
  readonly sourceUrl: string
  readonly title: string
  readonly fields: Readonly<Record<string, string | readonly string[]>>
}

/** One downloaded resource produced by a provider before Host persistence. */
export interface EngineResource {
  readonly watermarked?: boolean | undefined
  readonly kind: ResourceRecord['kind']
  readonly sourceUrl: string
  readonly detailUrl: string
  readonly relativePath: string
  readonly storageRoot: string
  readonly sizeBytes: number
  readonly sha256: string
}

/** Replaceable crawler provider consumed by the Host supervisor. */
/** Resolve host-wide concurrency from the available logical CPU count. */
export function resolveCrawlerConcurrency(threads: number): { detail: number; images: number } {
  return {
    detail: Math.max(2, Math.min(6, Math.floor(threads / 2))),
    images: Math.max(1, Math.min(4, Math.floor(threads / 3))),
  }
}

export interface CrawlerEngine {
  setDetailConcurrency(limit: number): void
  testRule(request: RuleTestRequest): Promise<RuleTestResult>
  testListSource(request: ListSourceTestRequest): Promise<ListSourceTestResult>
  testDetailSource(request: DetailSourceTestRequest): Promise<DetailSourceTestResult>
  downloadImage(job: CrawlerImageJob, site: SiteRecord, detailUrl: string, signal: AbortSignal): Promise<EngineResource>
  run(request: EngineRunRequest): Promise<void>
  pause(runId: TaskRunId): Promise<void>
  cancel(runId: TaskRunId): Promise<void>
}

/** Host-owned operations consumed by Remote, tools, and the Client transport. */
export interface SiteCrawlerHost {
  /** @param timeZone - IANA time zone for calendar-day totals. @returns Current overview statistics. */
  retryTaskImages(id: TaskId): Promise<void>
  getSystemSettings(): CrawlerSystemSettings
  saveSystemSettings(settings: CrawlerSystemSettings): Promise<CrawlerSystemSettings>
  getOverview(timeZone: string): CrawlerOverview
  queryLocalData(sql: string): Promise<LocalQueryResult>
  listSites(): readonly SiteRecord[]
  saveSite(site: SiteRecord, expectedRevision: number | null): Promise<SiteRecord>
  deleteSite(id: SiteId, expectedRevision: number): Promise<void>
  listRules(): readonly RuleRecord[]
  listRulesPage(page: number, pageSize: number, siteId: SiteId | null): RulePage
  saveRule(rule: RuleRecord, expectedRevision: number | null): Promise<RuleRecord>
  saveRuleConfiguration(rule: RuleRecord, configuration: RuleRevisionRecord): Promise<RuleRecord>
  listRuleRevisions(): readonly RuleRevisionRecord[]
  saveRuleRevision(revision: RuleRevisionRecord): Promise<RuleRevisionRecord>
  deleteRule(id: RuleId, expectedRevision: number): Promise<void>
  listTasks(): readonly TaskRecord[]
  saveTask(task: TaskRecord, expectedRevision: number | null): Promise<TaskRecord>
  deleteTask(id: TaskId): Promise<void>
  transitionTask(id: TaskId, expectedRevision: number, next: TaskStatus): Promise<TaskRecord>
  testRule(request: RuleTestRequest): Promise<RuleTestResult>
  testListSource(request: ListSourceTestRequest): Promise<ListSourceTestResult>
  testDetailSource(request: DetailSourceTestRequest): Promise<DetailSourceTestResult>
  runPythonRule(request: PythonRuleRunRequest): Promise<PythonRuleRunResult>
  startTask(id: TaskId, expectedRevision: number): Promise<TaskRecord>
  pauseTask(id: TaskId, expectedRevision: number): Promise<TaskRecord>
  cancelTask(id: TaskId, expectedRevision: number): Promise<TaskRecord>
  listResources(): readonly ResourceRecord[]
  /**
   * Delete a local resource and unlink its file when it has no other resource records.
   * @param id - Resource to delete.
   */
  deleteResource(id: ResourceId): Promise<void>
  /** @param id - Resource whose containing directory opens in the host file manager. */
  /** @param id - Downloaded image to read. @returns A data URL containing the stored file. */
  readResourceImage(id: ResourceId): Promise<string>
  openResourceDirectory(id: ResourceId): Promise<void>
  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: ResourceRecord['kind'] | null, keyword: string): ResourcePage
  listArticles(): readonly ArticleRecord[]
  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string): ArticlePage
  listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number): ArticlePage
  listRunArticles(runId: TaskRunId): readonly ArticleRecord[]
  deleteArticles(ids: readonly ArticleId[]): Promise<number>
  deleteArticlesWithImages(ids: readonly ArticleId[]): Promise<ArticleDeleteResult>
  /** Remove persisted collection and synchronization records for this host. */
  clearCollectedData(): Promise<void>
  clearTaskArticles(taskId: TaskId): Promise<ArticleDeleteResult>
  /**
   * Generate and persist a rewrite with the selected prompt.
   * @param id - Collected article.
   * @param promptId - Saved prompt identifier.
   * @param contentType - Rule-assigned type or the user's selection for legacy data.
   * @returns Article with its generated text and the original fields.
   */
  rewriteArticle(id: ArticleId, promptId: string, contentType: 'software' | 'game'): Promise<ArticleRecord>
  listSyncTargets(): readonly SyncTargetSummary[]
  saveSyncTarget(target: SyncTargetRecord): Promise<SyncTargetSummary>
  deleteSyncTarget(id: SyncTargetId): Promise<void>
  testSyncTarget(target: SyncTargetRecord): Promise<readonly string[]>
  listMysqlColumns(targetId: SyncTargetId, table: string): Promise<readonly MysqlColumn[]>
  listFieldMappings(): readonly FieldMappingRecord[]
  saveFieldMapping(mapping: FieldMappingRecord): Promise<FieldMappingRecord>
  deleteFieldMapping(id: FieldMappingId): Promise<void>
  listSyncRuns(): readonly SyncRunRecord[]
  syncArticles(targetId: SyncTargetId): Promise<SyncResult>
  listTaskRuns(): readonly TaskRunRecord[]
  listMysqlCategories(targetId: SyncTargetId): Promise<readonly MysqlCategory[]>
  readRewritePrompts(): RewritePromptSettings
  saveRewritePrompts(settings: RewritePromptSettings): Promise<RewritePromptSettings>
  listSyncTasks(): readonly SyncTaskRecord[]
  saveSyncTask(task: SyncTaskRecord): Promise<SyncTaskRecord>
  deleteSyncTask(id: SyncTaskId): Promise<void>
  startSyncTask(id: SyncTaskId): Promise<SyncTaskRecord>
  /**
   * Read the latest successful or failed synchronization attempt for an article.
   * @param articleId - Local article identifier.
   * @returns Recorded outcome and the associated target database, when available.
   */
  getArticleSyncStatus(articleId: ArticleId): ArticleSyncStatus
  listSyncLogsPage(taskId: SyncTaskId, page: number, pageSize: number): SyncLogPage
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    crawlerEngine: CrawlerEngine
    siteCrawler: SiteCrawlerHost
  }
}

/** Fail a closed-union switch when a new member is not handled. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled discriminant: ${String(value)}`)
}
