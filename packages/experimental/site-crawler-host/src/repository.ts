/** Durable repository over one open storage domain. */
import type { RewritePromptSettings } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain'
import {
  canTransitionTask,
  defaultCrawlerRequestTimeout,
  defaultCrawlerRequestRate,
  type ArticleId,
  type ArticleRecord,
  type CrawlRequestId,
  type CrawlRequestRecord,
  type CrawlerImageJob,
  type ResourceId,
  type ResourceRecord,
  type RuleId,
  type RuleRecord,
  type RuleRevisionId,
  type RuleRevisionRecord,
  type SiteId,
  type SiteRecord,
  type TaskId,
  type TaskRecord,
  type TaskRunId,
  type TaskRunRecord,
  type TaskStatus,
  type CrawlerSystemSettings, type CrawlerOverview, type ArticleSyncStatus, type SyncTargetId, type SyncTargetRecord, type SyncTargetSummary,
  type FieldMappingId, type FieldMappingRecord, type SyncRunId, type SyncRunRecord,
  type SyncTaskId, type SyncTaskRecord, type SyncLogId, type SyncLogRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SiteCrawlerDomainSpec } from './domain.ts'
import { RepositoryError } from './errors.ts'

export interface RepositoryTables {
  readonly sites: KvTable<SiteId, SiteRecord>
  readonly rules: KvTable<RuleId, RuleRecord>
  readonly ruleRevisions: KvTable<RuleRevisionId, RuleRevisionRecord>
  readonly tasks: KvTable<TaskId, TaskRecord>
  readonly taskRuns: KvTable<TaskRunId, TaskRunRecord>
  readonly crawlRequests: KvTable<CrawlRequestId, CrawlRequestRecord>
  readonly resources: KvTable<ResourceId, ResourceRecord>
  readonly articles: KvTable<ArticleId, ArticleRecord>
  readonly syncTargets: KvTable<SyncTargetId, SyncTargetRecord>
  readonly fieldMappings: KvTable<FieldMappingId, FieldMappingRecord>
  readonly syncRuns: KvTable<SyncRunId, SyncRunRecord>
  readonly syncTasks: KvTable<SyncTaskId, SyncTaskRecord>
  readonly crawlerSettings: KvTable<'settings', CrawlerSystemSettings>
  readonly requestRates: KvTable<'requests_per_minute', number>
  readonly systemSettings: KvTable<'request_timeout_seconds', number>
  readonly rewritePrompts: KvTable<'settings', RewritePromptSettings>
  readonly syncLogs: KvTable<SyncLogId, SyncLogRecord>
}

/** Project the declared domain into stable repository table names. */
export function repositoryTables(domain: Domain<SiteCrawlerDomainSpec>): RepositoryTables {
  return {
    sites: domain.table('sites'),
    rules: domain.table('rules'),
    ruleRevisions: domain.table('rule_revisions'),
    tasks: domain.table('tasks'),
    taskRuns: domain.table('task_runs'),
    crawlRequests: domain.table('crawl_requests'),
    resources: domain.table('resources'),
    articles: domain.table('articles'),
    syncTargets: domain.table('sync_targets'),
    fieldMappings: domain.table('field_mappings'),
    syncRuns: domain.table('sync_runs'),
    syncTasks: domain.table('sync_tasks'),
    crawlerSettings: domain.table('crawler_settings'),
    requestRates: domain.table('request_rates'),
    systemSettings: domain.table('system_settings'),
    rewritePrompts: domain.table('rewrite_prompts'),
    syncLogs: domain.table('sync_logs'),
  }
}

/** Host-owned durable state and optimistic-concurrency API. */
export class SiteCrawlerRepository {
  constructor(private readonly tables: RepositoryTables) {}

  listSites(): readonly SiteRecord[] {
    return [...this.tables.sites.entries()].map(([, value]) => value).sort((left, right) => left.name.localeCompare(right.name))
  }

  async saveSite(site: SiteRecord, expectedRevision: number | null): Promise<SiteRecord> {
    return this.save(this.tables.sites, site.id, site, expectedRevision)
  }

  async deleteSite(id: SiteId, expectedRevision: number): Promise<void> {
    const current = this.tables.sites.get(id)
    if (!current) throw new RepositoryError('missing-record', `Site ${id} does not exist`)
    if (current.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Site ${id} changed before this operation`)
    const referenced = [...this.tables.rules.entries()].some(([, rule]) => rule.siteId === id)
      || [...this.tables.tasks.entries()].some(([, task]) => task.siteId === id)
    if (referenced) throw new RepositoryError('invalid-transition', `Site ${id} is still referenced by rules or tasks`)
    await this.tables.sites.delete(id)
  }

  listRules(): readonly RuleRecord[] {
    return [...this.tables.rules.entries()].map(([, value]) => value).sort((left, right) => left.name.localeCompare(right.name))
  }

  listRulesPage(page: number, pageSize: number, siteId: SiteId | null) {
    const filtered = this.listRules().filter(rule => siteId === null || rule.siteId === siteId)
    const start = (page - 1) * pageSize
    return {
      items: filtered.slice(start, start + pageSize).map(rule => ({
        rule,
        activeRevision: rule.activeRevisionId ? this.tables.ruleRevisions.get(rule.activeRevisionId) ?? null : null,
      })),
      page, pageSize, total: filtered.length,
    }
  }

  async saveRule(rule: RuleRecord, expectedRevision: number | null): Promise<RuleRecord> {
    if (!this.tables.sites.get(rule.siteId)) throw new RepositoryError('missing-record', `Site ${rule.siteId} does not exist`)
    if (rule.activeRevisionId) {
      const active = this.tables.ruleRevisions.get(rule.activeRevisionId)
      if (!active || active.ruleId !== rule.id) throw new RepositoryError('missing-record', `Active revision ${rule.activeRevisionId} does not belong to rule ${rule.id}`)
    }
    return this.save(this.tables.rules, rule.id, rule, expectedRevision)
  }

  /** Insert or replace the one current configuration for a rule. */
  async saveRuleConfiguration(rule: RuleRecord, configuration: RuleRevisionRecord): Promise<RuleRecord> {
    if (!this.tables.sites.get(rule.siteId)) throw new RepositoryError('missing-record', `Site ${rule.siteId} does not exist`)
    const current = this.tables.rules.get(rule.id)
    const currentRevisionIds = [...this.tables.ruleRevisions.entries()]
      .filter(([, value]) => value.ruleId === rule.id)
      .map(([id]) => id)
    const storedConfiguration = { ...configuration, number: 1, ruleId: rule.id }
    await this.tables.ruleRevisions.put(storedConfiguration.id, storedConfiguration)
    const storedRule = {
      ...rule,
      revision: 0,
      activeRevisionId: storedConfiguration.id,
      createdAt: current?.createdAt ?? rule.createdAt,
    }
    await this.tables.rules.put(storedRule.id, storedRule)
    await this.tables.ruleRevisions.deleteMany(currentRevisionIds.filter(id => id !== storedConfiguration.id))
    return storedRule
  }

  listRuleRevisions(): readonly RuleRevisionRecord[] {
    return [...this.tables.ruleRevisions.entries()].map(([, value]) => value).sort((left, right) => right.number - left.number)
  }

  async saveRuleRevision(revision: RuleRevisionRecord): Promise<RuleRevisionRecord> {
    if (this.tables.ruleRevisions.get(revision.id)) throw new RepositoryError('already-exists', `Rule revision ${revision.id} already exists`)
    if (!this.tables.rules.get(revision.ruleId)) throw new RepositoryError('missing-record', `Rule ${revision.ruleId} does not exist`)
    if ([...this.tables.ruleRevisions.entries()].some(([, current]) => current.ruleId === revision.ruleId && current.number === revision.number)) {
      throw new RepositoryError('already-exists', `Rule ${revision.ruleId} already has revision ${revision.number}`)
    }
    await this.tables.ruleRevisions.put(revision.id, revision)
    return revision
  }

  async deleteRule(id: RuleId, expectedRevision: number): Promise<void> {
    const current = this.tables.rules.get(id)
    if (!current) throw new RepositoryError('missing-record', `Rule ${id} does not exist`)
    if (current.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Rule ${id} changed before this operation`)
    if ([...this.tables.tasks.entries()].some(([, task]) => task.listRuleId === id || task.detailRuleId === id)) {
      throw new RepositoryError('invalid-transition', `Rule ${id} is still referenced by tasks`)
    }
    const revisionIds = [...this.tables.ruleRevisions.entries()].filter(([, value]) => value.ruleId === id).map(([key]) => key)
    await this.tables.ruleRevisions.deleteMany(revisionIds)
    await this.tables.rules.delete(id)
  }

  listTasks(): readonly TaskRecord[] {
    return [...this.tables.tasks.entries()].map(([, value]) => value).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  async saveTask(task: TaskRecord, expectedRevision: number | null): Promise<TaskRecord> {
    if (task.endPage < task.startPage) {
      throw new RepositoryError('invalid-transition', 'Task end page must not precede its start page')
    }
    const listRule = this.tables.rules.get(task.listRuleId)
    const detailRule = this.tables.rules.get(task.detailRuleId)
    if (!this.tables.sites.get(task.siteId) || !listRule?.activeRevisionId || !detailRule?.activeRevisionId) throw new RepositoryError('missing-record', `Task ${task.id} refers to unavailable configuration`)
    if (listRule.siteId !== task.siteId || detailRule.siteId !== task.siteId) throw new RepositoryError('invalid-transition', `Task ${task.id} combines a site with another site's rule`)
    const current = this.tables.tasks.get(task.id)
    if (expectedRevision === null && task.status !== 'queued') throw new RepositoryError('invalid-transition', 'A new task must be queued')
    if (current && task.status !== current.status) throw new RepositoryError('invalid-transition', 'Task status changes must use transitionTask')
    return this.save(this.tables.tasks, task.id, task, expectedRevision)
  }

  async transitionTask(id: TaskId, expectedRevision: number, next: TaskStatus): Promise<TaskRecord> {
    const current = this.tables.tasks.get(id)
    if (!current) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
    if (current.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Task ${id} changed before this operation`)
    if (!canTransitionTask(current.status, next)) {
      throw new RepositoryError('invalid-transition', `Task cannot move from ${current.status} to ${next}`)
    }
    return this.tables.tasks.update(id, (latest) => {
      if (latest.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Task ${id} changed before this operation`)
      return { ...latest, status: next, revision: latest.revision + 1, updatedAt: new Date().toISOString() }
    })
  }

  async updateTaskProgress(id: TaskId, discovered: number, processed: number, skipped: number): Promise<TaskRecord> {
    return this.tables.tasks.update(id, current => ({
      ...current,
      revision: current.revision + 1,
      total: current.total + discovered,
      collected: current.collected + processed,
      skipped: current.skipped + skipped,
      updatedAt: new Date().toISOString(),
    }))
  }

  async deleteTask(id: TaskId): Promise<void> {
    const task = this.tables.tasks.get(id)
    if (!task) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
    if (task.status === 'running' || task.status === 'pausing' || task.status === 'cancelling') throw new RepositoryError('invalid-transition', `Task ${id} is running`)
    await this.tables.tasks.delete(id)
  }

  async clearCollectedData(): Promise<void> {
    const { syncLogs, syncRuns, syncTasks, resources, articles, crawlRequests, taskRuns, tasks } = this.tables
    await syncLogs.deleteMany([...syncLogs.keys()])
    await syncRuns.deleteMany([...syncRuns.keys()])
    await syncTasks.deleteMany([...syncTasks.keys()])
    await resources.deleteMany([...resources.keys()])
    await articles.deleteMany([...articles.keys()])
    await crawlRequests.deleteMany([...crawlRequests.keys()])
    await taskRuns.deleteMany([...taskRuns.keys()])
    await tasks.deleteMany([...tasks.keys()])
  }

  async clearTaskProgress(id: TaskId): Promise<void> {
    const task = this.tables.tasks.get(id)
    if (!task) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
    await this.tables.tasks.put(id, { ...task, revision: task.revision + 1, collected: 0, total: 0, skipped: 0, updatedAt: new Date().toISOString() })
  }

  listResources(): readonly ResourceRecord[] {
    return [...this.tables.resources.entries()].map(([, value]) => value).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  listResourcesPage(page: number, pageSize: number, siteId: SiteId | null, kind: ResourceRecord['kind'] | null, keyword: string) {
    const needle = keyword.trim().toLocaleLowerCase()
    const filtered = this.listResources().filter(resource => {
      if (siteId && resource.siteId !== siteId) return false
      if (kind && resource.kind !== kind) return false
      return !needle || [resource.sourceUrl, resource.detailUrl, resource.relativePath].some(value => value.toLocaleLowerCase().includes(needle))
    })
    const start = (page - 1) * pageSize
    return { items: filtered.slice(start, start + pageSize), page, pageSize, total: filtered.length }
  }

  listArticles(): readonly ArticleRecord[] {
    return [...this.tables.articles.entries()].map(([, value]) => value).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  listArticlesPage(page: number, pageSize: number, siteId: SiteId | null, keyword: string) {
    const needle = keyword.trim().toLocaleLowerCase()
    const filtered = this.listArticles().filter(article => {
      if (siteId && article.siteId !== siteId) return false
      if (!needle) return true
      return [article.title, article.sourceUrl, ...Object.values(article.fields).flat()].some(value => value.toLocaleLowerCase().includes(needle))
    })
    const start = (page - 1) * pageSize
    return { items: filtered.slice(start, start + pageSize), page, pageSize, total: filtered.length }
  }

  listTaskArticlesPage(taskId: TaskId, page: number, pageSize: number) {
    const runIds = new Set([...this.tables.taskRuns.entries()].filter(([, run]) => run.taskId === taskId).map(([id]) => id))
    const legacyUrls = new Set(this.listResources().filter(resource => runIds.has(resource.runId)).map(resource => resource.detailUrl))
    const filtered = this.listArticles().filter(article => article.taskId === taskId || (!article.taskId && legacyUrls.has(article.sourceUrl)))
    const start = (page - 1) * pageSize
    return { items: filtered.slice(start, start + pageSize), page, pageSize, total: filtered.length }
  }

  listRunArticles(runId: TaskRunId): readonly ArticleRecord[] {
    const legacyUrls = new Set(this.listResources().filter(resource => resource.runId === runId).map(resource => resource.detailUrl))
    return this.listArticles().filter(article => article.runId === runId || (!article.runId && legacyUrls.has(article.sourceUrl)))
  }

  async deleteArticles(ids: readonly ArticleId[]): Promise<number> {
    return this.tables.articles.deleteMany(ids)
  }

  async saveArticleRewrite(id: ArticleId, status: ArticleRecord['rewriteStatus'], content: string, prompt: string): Promise<ArticleRecord> {
    if (!this.tables.articles.get(id)) throw new RepositoryError('missing-record', `Article ${id} does not exist`)
    return this.tables.articles.update(id, article => ({ ...article, rewriteStatus: status, rewrittenContent: content, rewritePrompt: prompt }))
  }

  articles(ids: readonly ArticleId[]): readonly ArticleRecord[] {
    const selected = new Set(ids)
    return this.listArticles().filter(article => selected.has(article.id))
  }

  resourcesForArticles(articles: readonly ArticleRecord[]): readonly ResourceRecord[] {
    const urls = new Set(articles.map(article => article.sourceUrl))
    return this.listResources().filter(resource => resource.kind === 'image' && urls.has(resource.detailUrl))
  }

  resource(id: ResourceId): ResourceRecord | undefined { return this.tables.resources.get(id) }

  async deleteResources(ids: readonly ResourceId[]): Promise<number> { return this.tables.resources.deleteMany(ids) }

  listSyncTargets(): readonly SyncTargetSummary[] {
    return [...this.tables.syncTargets.entries()].map(([, value]) => {
      const { password, ...summary } = value
      return { ...summary, hasPassword: password.length > 0 }
    }).sort((left, right) => left.name.localeCompare(right.name))
  }
  syncTarget(id: SyncTargetId): SyncTargetRecord | undefined { return this.tables.syncTargets.get(id) }
  async saveSyncTarget(target: SyncTargetRecord): Promise<SyncTargetSummary> {
    const current = this.tables.syncTargets.get(target.id)
    const stored = { ...target, password: target.password || current?.password || '' }
    await this.tables.syncTargets.put(target.id, stored)
    const { password, ...summary } = stored
    return { ...summary, hasPassword: password.length > 0 }
  }
  async deleteSyncTarget(id: SyncTargetId): Promise<void> {
    await this.tables.fieldMappings.deleteMany([...this.tables.fieldMappings.entries()].filter(([, value]) => value.targetId === id).map(([key]) => key))
    await this.tables.syncTargets.delete(id)
  }
  listFieldMappings(): readonly FieldMappingRecord[] {
    return [...this.tables.fieldMappings.entries()].map(([, value]) => value).sort((left, right) => left.table.localeCompare(right.table))
  }
  async saveFieldMapping(mapping: FieldMappingRecord): Promise<FieldMappingRecord> {
    if (!this.tables.syncTargets.get(mapping.targetId)) throw new RepositoryError('missing-record', `Sync target ${mapping.targetId} does not exist`)
    const previous = [...this.tables.fieldMappings.entries()].filter(([id, value]) => id !== mapping.id && value.targetId === mapping.targetId && value.table === mapping.table).map(([id]) => id)
    await this.tables.fieldMappings.deleteMany(previous)
    await this.tables.fieldMappings.put(mapping.id, mapping)
    return mapping
  }
  async deleteFieldMapping(id: FieldMappingId): Promise<void> { await this.tables.fieldMappings.delete(id) }
  listSyncRuns(): readonly SyncRunRecord[] {
    return [...this.tables.syncRuns.entries()].map(([, value]) => value).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }
  async saveSyncRun(run: SyncRunRecord): Promise<void> { await this.tables.syncRuns.put(run.id, run) }
  listTaskRuns(): readonly TaskRunRecord[] {
    return [...this.tables.taskRuns.entries()].map(([, value]) => value).sort((left, right) => right.startedAt.localeCompare(left.startedAt))
  }
  getSystemSettings(): CrawlerSystemSettings {
    const current = this.tables.crawlerSettings.get('settings')
    if (current) return current
    const rate = this.tables.requestRates.get('requests_per_minute') ?? defaultCrawlerRequestRate
    return {
      detailConcurrency: 0, imageConcurrency: 0,
      requestIntervalSeconds: Math.ceil(60_000 / rate) / 1000,
      requestTimeoutSeconds: this.tables.systemSettings.get('request_timeout_seconds') ?? defaultCrawlerRequestTimeout,
    }
  }

  async saveSystemSettings(settings: CrawlerSystemSettings): Promise<CrawlerSystemSettings> {
    await this.tables.crawlerSettings.put('settings', settings)
    return settings
  }

  readRewritePrompts(): RewritePromptSettings {
    return this.tables.rewritePrompts.get('settings') ?? { prompts: [] }
  }

  async saveRewritePrompts(settings: RewritePromptSettings): Promise<RewritePromptSettings> {
    await this.tables.rewritePrompts.put('settings', settings)
    return settings
  }

  listSyncTasks(): readonly SyncTaskRecord[] {
    return [...this.tables.syncTasks.entries()].map(([, value]) => value).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }
  syncTask(id: SyncTaskId): SyncTaskRecord | undefined { return this.tables.syncTasks.get(id) }
  async saveSyncTask(task: SyncTaskRecord): Promise<SyncTaskRecord> {
    if (!this.tables.syncTargets.get(task.targetId)) throw new RepositoryError('missing-record', `Sync target ${task.targetId} does not exist`)
    await this.tables.syncTasks.put(task.id, task)
    return task
  }
  async updateSyncTask(id: SyncTaskId, update: (task: SyncTaskRecord) => SyncTaskRecord): Promise<SyncTaskRecord> {
    return this.tables.syncTasks.update(id, update)
  }
  async deleteSyncTask(id: SyncTaskId): Promise<void> {
    await this.tables.syncLogs.deleteMany([...this.tables.syncLogs.entries()].filter(([, value]) => value.taskId === id).map(([key]) => key))
    await this.tables.syncTasks.delete(id)
  }
  async saveSyncLog(log: SyncLogRecord): Promise<void> { await this.tables.syncLogs.put(log.id, log) }
  async clearSyncLogs(taskId: SyncTaskId): Promise<void> {
    await this.tables.syncLogs.deleteMany([...this.tables.syncLogs.entries()].filter(([, value]) => value.taskId === taskId).map(([key]) => key))
  }
  /** @param timeZone - IANA time zone for calendar-day totals. @returns Current overview statistics. */
  getOverview(timeZone: string): CrawlerOverview {
    const clock = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    const today = clock.format(new Date())
    const date = new Date(today + 'T00:00:00Z')
    const trend = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(date)
      day.setUTCDate(day.getUTCDate() - (6 - index))
      return { date: day.toISOString().slice(0, 10), count: 0 }
    })
    const days = new Map(trend.map(day => [day.date, day]))
    let pendingRewrite = 0
    for (const [, article] of this.tables.articles.entries()) {
      const day = days.get(clock.format(new Date(article.createdAt)))
      if (day) day.count += 1
      if (article.rewriteStatus !== 'done' || !article.rewrittenContent.trim()) pendingRewrite += 1
    }
    const running: CrawlerOverview['running'][number][] = []
    for (const task of this.listTasks()) {
      if (task.status === 'running') running.push({ id: task.id, name: task.name, kind: 'crawl', processed: task.collected, total: task.total })
    }
    const syncTasks = this.listSyncTasks()
    for (const task of syncTasks) {
      if (task.status === 'running') running.push({ id: task.id, name: task.name, kind: 'sync', processed: task.processed, total: task.total })
    }
    const failures: CrawlerOverview['failures'][number][] = []
    for (const run of this.listTaskRuns()) {
      if (run.status !== 'failed') continue
      const task = this.tables.tasks.get(run.taskId)
      failures.push({ id: run.id, name: task?.name ?? '采集任务', kind: 'crawl', detail: run.failure?.detail ?? '', at: run.finishedAt ?? run.startedAt })
    }
    for (const task of syncTasks) {
      if (task.status !== 'failed' && task.status !== 'partial') continue
      failures.push({ id: task.id, name: task.name, kind: 'sync', detail: task.detail, at: task.finishedAt ?? task.updatedAt })
    }
    let todaySyncFailures = 0
    for (const [, log] of this.tables.syncLogs.entries()) {
      if (log.status === 'failed' && clock.format(new Date(log.createdAt)) === today) todaySyncFailures += 1
    }
    failures.sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    return { trend, pendingRewrite, todaySyncFailures, running, failures: failures.slice(0, 5) }
  }

  getArticleSyncStatus(articleId: ArticleId): ArticleSyncStatus {
    let latest: SyncLogRecord | undefined
    for (const [, log] of this.tables.syncLogs.entries()) {
      if (log.articleId !== articleId || log.status === 'skipped') continue
      if (!latest || log.createdAt > latest.createdAt) latest = log
    }
    if (!latest || latest.status === 'skipped') return { status: 'unsynced', database: null }
    const task = this.tables.syncTasks.get(latest.taskId)
    const database = task ? this.tables.syncTargets.get(task.targetId)?.database : undefined
    return { status: latest.status, database: database ?? null }
  }

  listSyncLogsPage(taskId: SyncTaskId, page: number, pageSize: number) {
    const items = [...this.tables.syncLogs.entries()].map(([, value]) => value)
      .filter(log => log.taskId === taskId).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    const start = (page - 1) * pageSize
    return { items: items.slice(start, start + pageSize), page, pageSize, total: items.length }
  }

  ruleRevision(id: RuleRevisionId): RuleRevisionRecord | undefined { return this.tables.ruleRevisions.get(id) }
  site(id: SiteId): SiteRecord | undefined { return this.tables.sites.get(id) }
  task(id: TaskId): TaskRecord | undefined { return this.tables.tasks.get(id) }
  nextTaskRunAttempt(taskId: TaskId): number {
    return 1 + Math.max(0, ...[...this.tables.taskRuns.entries()]
      .map(([, run]) => run)
      .filter(run => run.taskId === taskId)
      .map(run => run.attempt))
  }
  async saveTaskRun(run: TaskRunRecord): Promise<void> { await this.tables.taskRuns.put(run.id, run) }
  async updateTaskRun(id: TaskRunId, update: (run: TaskRunRecord) => TaskRunRecord): Promise<TaskRunRecord> {
    return this.tables.taskRuns.update(id, update)
  }
  /** @param id - Owning collection task. @returns Outstanding and failed image counts. */
  taskImageStatus(id: TaskId): { pending: number; failed: number } {
    let pending = 0
    let failed = 0
    for (const [, article] of this.tables.articles.entries()) {
      if (article.taskId !== id) continue
      for (const image of article.images ?? []) {
        if (image.status === 'pending') pending += 1
        if (image.status === 'failed') failed += 1
      }
    }
    return { pending, failed }
  }

  *pendingImages(): Iterable<[ArticleRecord, CrawlerImageJob]> {
    for (const [, article] of this.tables.articles.entries()) {
      for (const image of article.images ?? []) {
        if (image.status === 'pending') yield [article, image]
      }
    }
  }

  /** Update only image work so concurrent rewrites preserve both results. */
  async updateArticleImages(id: ArticleId, update: (article: ArticleRecord) => ArticleRecord): Promise<void> {
    if (!this.tables.articles.get(id)) return
    await this.tables.articles.update(id, update)
  }

  async saveArticle(article: ArticleRecord): Promise<void> {
    if (this.hasArticle(article.siteId, article.sourceUrl)) return
    await this.tables.articles.put(article.id, article)
  }
  hasArticle(siteId: SiteId, sourceUrl: string): boolean {
    return [...this.tables.articles.entries()].some(([, article]) => article.siteId === siteId && article.sourceUrl === sourceUrl)
  }
  async saveResource(resource: ResourceRecord): Promise<void> { await this.tables.resources.put(resource.id, resource) }

  /** Mark process-owned transient states as interrupted after restart. */
  async recoverInterrupted(): Promise<number> {
    let recovered = 0
    for (const [id, task] of this.tables.tasks.entries()) {
      if (task.status !== 'running' && task.status !== 'pausing' && task.status !== 'cancelling') continue
      await this.tables.tasks.update(id, (latest) => ({
        ...latest,
        status: 'interrupted',
        revision: latest.revision + 1,
        updatedAt: new Date().toISOString(),
      }))
      recovered += 1
    }
    for (const [id, run] of this.tables.taskRuns.entries()) {
      if (run.status !== 'running' && run.status !== 'pausing' && run.status !== 'cancelling') continue
      await this.tables.taskRuns.update(id, (latest) => ({
        ...latest,
        status: 'interrupted',
        finishedAt: new Date().toISOString(),
        failure: { kind: 'persistence', code: 'process-interrupted', detail: 'The crawler process stopped before this run completed', state: 'unchanged' },
      }))
    }
    for (const [id, task] of this.tables.syncTasks.entries()) {
      if (task.status !== 'running') continue
      const now = new Date().toISOString()
      await this.tables.syncTasks.update(id, latest => ({
        ...latest, status: 'failed', detail: 'The application stopped before synchronization completed', finishedAt: now, updatedAt: now,
      }))
    }
    return recovered
  }

  private async save<K extends string, V extends { readonly revision: number }>(
    table: KvTable<K, V>, key: K, value: V, expectedRevision: number | null,
  ): Promise<V> {
    const current = table.get(key)
    if (expectedRevision === null) {
      if (current) throw new RepositoryError('already-exists', `Record ${key} already exists`)
      if (value.revision !== 0) throw new RepositoryError('revision-conflict', `New record ${key} must start at revision 0`)
      await table.put(key, value)
      return value
    }
    if (!current) throw new RepositoryError('missing-record', `Record ${key} does not exist`)
    if (current.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Record ${key} changed before this operation`)
    if (value.revision !== expectedRevision + 1) throw new RepositoryError('revision-conflict', `Record ${key} must advance by one revision`)
    return table.update(key, (latest) => {
      if (latest.revision !== expectedRevision) throw new RepositoryError('revision-conflict', `Record ${key} changed before this operation`)
      return value
    })
  }
}
