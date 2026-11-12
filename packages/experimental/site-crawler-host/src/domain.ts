/** Durable site-crawler domain declaration. */
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import {
  ArticleId,
  CrawlRequestId,
  ResourceId,
  RuleId,
  RuleRevisionId,
  SiteId,
  TaskId,
  TaskRunId,
  SyncTargetId, FieldMappingId, SyncRunId,
  crawlRuleSchema,
  taskStatuses,
  type ArticleRecord,
  type CrawlRequestRecord,
  type CrawlerFailure,
  type ResourceRecord,
  type RuleRecord,
  type RuleRevisionRecord,
  type SiteRecord,
  type TaskRecord,
  type TaskRunRecord,
  type SyncTargetRecord, type FieldMappingRecord, type SyncRunRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { z } from 'zod'

const timestamp = z.string().min(1)
const revision = z.number().int().nonnegative()
const siteId = z.string().min(1).transform(SiteId)
const ruleId = z.string().min(1).transform(RuleId)
const ruleRevisionId = z.string().min(1).transform(RuleRevisionId)
const taskId = z.string().min(1).transform(TaskId)
const taskRunId = z.string().min(1).transform(TaskRunId)
const syncTargetId = z.string().min(1).transform(SyncTargetId)

const failureSchema: z.ZodType<CrawlerFailure> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('configuration'), code: z.string(), detail: z.string() }),
  z.object({ kind: z.literal('policy'), code: z.string(), detail: z.string() }),
  z.object({ kind: z.literal('navigation'), code: z.string(), detail: z.string(), retryable: z.boolean() }),
  z.object({ kind: z.literal('extraction'), code: z.string(), detail: z.string() }),
  z.object({ kind: z.literal('download'), code: z.string(), detail: z.string(), retryable: z.boolean() }),
  z.object({ kind: z.literal('persistence'), code: z.string(), detail: z.string(), state: z.enum(['unchanged', 'unknown']) }),
  z.object({ kind: z.literal('cancelled'), code: z.literal('cancelled'), detail: z.string() }),
  z.object({ kind: z.literal('provider-unavailable'), code: z.string(), detail: z.string() }),
])

const siteSchema: z.ZodType<SiteRecord> = z.object({
  id: siteId,
  revision,
  name: z.string().min(1),
  baseUrl: z.url(),
  allowedHosts: z.array(z.string().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i)).max(64).readonly(),
  notes: z.string(),
  enabled: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

const ruleSchema: z.ZodType<RuleRecord> = z.object({
  id: ruleId,
  siteId,
  revision,
  name: z.string().min(1),
  activeRevisionId: ruleRevisionId.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

const ruleRevisionSchema: z.ZodType<RuleRevisionRecord> = z.object({
  id: ruleRevisionId,
  ruleId,
  number: z.number().int().positive(),
  rule: crawlRuleSchema,
  pythonCode: z.string().max(256_000).optional(),
  testedAt: timestamp.nullable(),
  createdAt: timestamp,
})

const taskSchema: z.ZodType<TaskRecord> = z.object({
  id: taskId,
  siteId,
  listRuleId: ruleId,
  detailRuleId: ruleId,
  revision,
  name: z.string().min(1),
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
  storageRoot: z.string().max(4096).default(''),
  status: z.enum(taskStatuses),
  collected: z.number().int().nonnegative().default(0),
  total: z.number().int().nonnegative().default(0),
  skipped: z.number().int().nonnegative().default(0),
  createdAt: timestamp,
  updatedAt: timestamp,
})

const taskRunSchema: z.ZodType<TaskRunRecord> = z.object({
  id: taskRunId,
  taskId,
  attempt: z.number().int().positive(),
  status: z.enum(taskStatuses),
  startedAt: timestamp,
  finishedAt: timestamp.nullable(),
  failure: failureSchema.nullable(),
})

const requestSchema: z.ZodType<CrawlRequestRecord> = z.object({
  id: z.string().min(1).transform(CrawlRequestId),
  runId: taskRunId,
  url: z.url(),
  kind: z.enum(['list', 'detail', 'download']),
  status: z.enum(['pending', 'running', 'completed', 'failed']),
  attempts: z.number().int().nonnegative(),
  updatedAt: timestamp,
})

const resourceSchema = z.object({
  id: z.string().min(1).transform(ResourceId),
  runId: taskRunId,
  siteId,
  kind: z.enum(['image', 'apk', 'xapk', 'json']),
  sourceUrl: z.url(),
  detailUrl: z.union([z.url(), z.literal('')]).default(''),
  relativePath: z.string().min(1),
  storageRoot: z.string().default(''),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: timestamp,
})

const articleSchema = z.object({
  id: z.string().min(1).transform(ArticleId),
  taskId: taskId.nullable().default(null),
  runId: taskRunId.nullable().default(null),
  siteId,
  sourceUrl: z.url(),
  title: z.string(),
  fields: z.record(z.string(), z.union([z.string(), z.array(z.string()).readonly()])),
  rewriteStatus: z.enum(['raw', 'rewriting', 'done']).default('raw'),
  rewrittenContent: z.string().default(''),
  rewritePrompt: z.string().default(''),
  createdAt: timestamp,
})

const syncTargetSchema: z.ZodType<SyncTargetRecord> = z.object({
  id: syncTargetId, name: z.string().min(1), host: z.string().min(1), port: z.number().int().positive(),
  database: z.string().min(1), username: z.string().min(1), password: z.string(), createdAt: timestamp, updatedAt: timestamp,
})
const fieldMappingSchema: z.ZodType<FieldMappingRecord> = z.object({
  id: z.string().min(1).transform(FieldMappingId), targetId: syncTargetId, table: z.string().min(1),
  fields: z.record(z.string(), z.string()), createdAt: timestamp, updatedAt: timestamp,
})
const syncRunSchema: z.ZodType<SyncRunRecord> = z.object({
  id: z.string().min(1).transform(SyncRunId), targetId: syncTargetId,
  status: z.enum(['completed', 'partial', 'failed']), inserted: z.number().int().nonnegative(), failed: z.number().int().nonnegative(),
  detail: z.string(), createdAt: timestamp,
})

/** Typed row-store domain routed to the profile's configured SQLite backend. */
export const siteCrawlerDomainSpec = defineDomain({
  name: 'site_crawler',
  version: 1,
  layout: 'per-record',
  tables: {
    sites: domainTable<ReturnType<typeof SiteId>, SiteRecord>(siteSchema),
    rules: domainTable<ReturnType<typeof RuleId>, RuleRecord>(ruleSchema),
    rule_revisions: domainTable<ReturnType<typeof RuleRevisionId>, RuleRevisionRecord>(ruleRevisionSchema),
    tasks: domainTable<ReturnType<typeof TaskId>, TaskRecord>(taskSchema),
    task_runs: domainTable<ReturnType<typeof TaskRunId>, TaskRunRecord>(taskRunSchema),
    crawl_requests: domainTable<ReturnType<typeof CrawlRequestId>, CrawlRequestRecord>(requestSchema),
    resources: domainTable<ReturnType<typeof ResourceId>, ResourceRecord>(resourceSchema),
    articles: domainTable<ReturnType<typeof ArticleId>, ArticleRecord>(articleSchema),
    sync_targets: domainTable<ReturnType<typeof SyncTargetId>, SyncTargetRecord>(syncTargetSchema),
    field_mappings: domainTable<ReturnType<typeof FieldMappingId>, FieldMappingRecord>(fieldMappingSchema),
    sync_runs: domainTable<ReturnType<typeof SyncRunId>, SyncRunRecord>(syncRunSchema),
  },
})

export type SiteCrawlerDomainSpec = typeof siteCrawlerDomainSpec
