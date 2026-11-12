/** Host-owned task supervision over durable state and a replaceable engine. */
import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import {
  ArticleId,
  ResourceId,
  TaskRunId,
  type CrawlerEngine,
  type PythonRuleRunRequest,
  type PythonRuleRunResult,
  type RuleTestRequest,
  type RuleTestResult,
  type SiteCrawlerHost,
  type TaskId,
  type TaskRecord,
  type TaskRunRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import { RepositoryError } from './errors.ts'
import { runPythonRule } from './python-rule-runner.ts'
import { SiteCrawlerRepository } from './repository.ts'
import { MysqlSyncService } from './mysql-sync.ts'

interface ActiveRun {
  readonly runId: TaskRunId
  readonly completion: Promise<void>
  intent: 'run' | 'pause' | 'cancel'
}

/** Coordinates lifecycle commands while the repository remains the data owner. */
export class SiteCrawlerService implements SiteCrawlerHost {
  private readonly active = new Map<TaskId, ActiveRun>()
  private readonly mysqlSync: MysqlSyncService

  constructor(
    private readonly repository: SiteCrawlerRepository,
    private readonly engine: CrawlerEngine,
    private readonly subprocess: SubprocessRuntime,
    private readonly sandbox: SandboxProvider,
  ) { this.mysqlSync = new MysqlSyncService(repository) }

  listSites = (): ReturnType<SiteCrawlerRepository['listSites']> => this.repository.listSites()
  saveSite: SiteCrawlerHost['saveSite'] = (site, expectedRevision) => this.repository.saveSite(site, expectedRevision)
  deleteSite: SiteCrawlerHost['deleteSite'] = (id, expectedRevision) => this.repository.deleteSite(id, expectedRevision)
  listRules = (): ReturnType<SiteCrawlerRepository['listRules']> => this.repository.listRules()
  listRulesPage: SiteCrawlerHost['listRulesPage'] = (page, pageSize, siteId) => this.repository.listRulesPage(page, pageSize, siteId)
  saveRule: SiteCrawlerHost['saveRule'] = (rule, expectedRevision) => this.repository.saveRule(rule, expectedRevision)
  saveRuleConfiguration: SiteCrawlerHost['saveRuleConfiguration'] = (rule, configuration) => this.repository.saveRuleConfiguration(rule, configuration)
  listRuleRevisions = (): ReturnType<SiteCrawlerRepository['listRuleRevisions']> => this.repository.listRuleRevisions()
  saveRuleRevision: SiteCrawlerHost['saveRuleRevision'] = revision => this.repository.saveRuleRevision(revision)
  deleteRule: SiteCrawlerHost['deleteRule'] = (id, expectedRevision) => this.repository.deleteRule(id, expectedRevision)
  listTasks = (): ReturnType<SiteCrawlerRepository['listTasks']> => this.repository.listTasks()
  saveTask: SiteCrawlerHost['saveTask'] = (task, expectedRevision) => this.repository.saveTask(task, expectedRevision)
  deleteTask: SiteCrawlerHost['deleteTask'] = id => this.repository.deleteTask(id)
  transitionTask: SiteCrawlerHost['transitionTask'] = (id, expectedRevision, next) => this.repository.transitionTask(id, expectedRevision, next)
  listResources = (): ReturnType<SiteCrawlerRepository['listResources']> => this.repository.listResources()
  listResourcesPage: SiteCrawlerHost['listResourcesPage'] = (page, pageSize, siteId, kind, keyword) => this.repository.listResourcesPage(page, pageSize, siteId, kind, keyword)
  listArticles = (): ReturnType<SiteCrawlerRepository['listArticles']> => this.repository.listArticles()
  listArticlesPage: SiteCrawlerHost['listArticlesPage'] = (page, pageSize, siteId, keyword) => this.repository.listArticlesPage(page, pageSize, siteId, keyword)
  listTaskArticlesPage: SiteCrawlerHost['listTaskArticlesPage'] = (taskId, page, pageSize) => this.repository.listTaskArticlesPage(taskId, page, pageSize)
  deleteArticles: SiteCrawlerHost['deleteArticles'] = ids => this.repository.deleteArticles(ids)
  deleteArticlesWithImages: SiteCrawlerHost['deleteArticlesWithImages'] = ids => this.removeArticles(ids)
  clearTaskArticles: SiteCrawlerHost['clearTaskArticles'] = async taskId => {
    const result = await this.removeArticles(this.repository.listTaskArticlesPage(taskId, 1, Number.MAX_SAFE_INTEGER).items.map(article => article.id))
    await this.repository.clearTaskProgress(taskId)
    return result
  }
  saveArticleRewrite: SiteCrawlerHost['saveArticleRewrite'] = (id, status, content, prompt) => this.repository.saveArticleRewrite(id, status, content, prompt)
  listSyncTargets: SiteCrawlerHost['listSyncTargets'] = () => this.repository.listSyncTargets()
  saveSyncTarget: SiteCrawlerHost['saveSyncTarget'] = target => this.repository.saveSyncTarget(target)
  deleteSyncTarget: SiteCrawlerHost['deleteSyncTarget'] = id => this.repository.deleteSyncTarget(id)
  testSyncTarget: SiteCrawlerHost['testSyncTarget'] = target => this.mysqlSync.test(target)
  listMysqlColumns: SiteCrawlerHost['listMysqlColumns'] = (targetId, table) => this.mysqlSync.columns(targetId, table)
  listFieldMappings: SiteCrawlerHost['listFieldMappings'] = () => this.repository.listFieldMappings()
  saveFieldMapping: SiteCrawlerHost['saveFieldMapping'] = mapping => this.repository.saveFieldMapping(mapping)
  deleteFieldMapping: SiteCrawlerHost['deleteFieldMapping'] = id => this.repository.deleteFieldMapping(id)
  listSyncRuns: SiteCrawlerHost['listSyncRuns'] = () => this.repository.listSyncRuns()
  syncArticles: SiteCrawlerHost['syncArticles'] = targetId => this.mysqlSync.synchronize(targetId)

  testRule(request: RuleTestRequest): Promise<RuleTestResult> { return this.engine.testRule(request) }
  testListSource: SiteCrawlerHost['testListSource'] = request => this.engine.testListSource(request)
  testDetailSource: SiteCrawlerHost['testDetailSource'] = request => this.engine.testDetailSource(request)
  runPythonRule(request: PythonRuleRunRequest): Promise<PythonRuleRunResult> {
    return runPythonRule(this.subprocess, this.sandbox, request)
  }

  async startTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> {
    if (this.active.has(id)) throw new RepositoryError('invalid-transition', `Task ${id} already has an active run`)
    const task = this.repository.task(id)
    if (!task) throw new RepositoryError('missing-record', `Task ${id} does not exist`)
    const site = this.repository.site(task.siteId)
    const listHeader = this.repository.listRules().find(rule => rule.id === task.listRuleId)
    const detailHeader = this.repository.listRules().find(rule => rule.id === task.detailRuleId)
    const listRevision = listHeader?.activeRevisionId ? this.repository.ruleRevision(listHeader.activeRevisionId) : undefined
    const detailRevision = detailHeader?.activeRevisionId ? this.repository.ruleRevision(detailHeader.activeRevisionId) : undefined
    if (!site || !listRevision || !detailRevision) throw new RepositoryError('missing-record', `Task ${id} refers to unavailable configuration`)
    const combinedRule = { ...listRevision.rule, detail: detailRevision.rule.detail }
    const queued = task.status === 'queued'
      ? task
      : await this.repository.transitionTask(id, expectedRevision, 'queued')
    const running = await this.repository.transitionTask(id, queued.revision, 'running')
    const run: TaskRunRecord = {
      id: TaskRunId(randomUUID()), taskId: id, attempt: this.repository.nextTaskRunAttempt(id), status: 'running',
      startedAt: new Date().toISOString(), finishedAt: null, failure: null,
    }
    await this.repository.saveTaskRun(run)
    const controller = new AbortController()
    const active: ActiveRun = { runId: run.id, intent: 'run', completion: Promise.resolve() }
    const completion = this.execute(running, run, site, combinedRule, controller.signal, active)
    this.active.set(id, { ...active, completion })
    return running
  }

  async pauseTask(id: TaskId, expectedRevision: number): Promise<TaskRecord> {
    const active = this.active.get(id)
    if (!active) throw new RepositoryError('invalid-transition', `Task ${id} is not running`)
    const task = await this.repository.transitionTask(id, expectedRevision, 'pausing')
    active.intent = 'pause'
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
    await this.engine.cancel(active.runId)
    return cancelling
  }

  /** Cancel and await every process-owned run during plugin disposal. */
  async close(): Promise<void> {
    await Promise.all([...this.active.values()].map(async active => {
      active.intent = 'cancel'
      await this.engine.cancel(active.runId)
      await active.completion
    }))
  }

  private async execute(
    task: TaskRecord,
    run: TaskRunRecord,
    site: NonNullable<ReturnType<SiteCrawlerRepository['site']>>,
    rule: RuleTestRequest['rule'],
    signal: AbortSignal,
    active: ActiveRun,
  ): Promise<void> {
    try {
      await this.engine.run({
        task, run, site, rule, signal,
        shouldSkipArticle: sourceUrl => this.repository.hasArticle(site.id, sourceUrl),
        onProgress: (discovered, processed, skipped) => this.repository.updateTaskProgress(task.id, discovered, processed, skipped).then(() => undefined),
        onArticle: async article => this.repository.saveArticle({
          id: ArticleId(randomUUID()), taskId: task.id, runId: run.id, siteId: site.id, ...article,
          rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: new Date().toISOString(),
        }),
        onResource: async resource => this.repository.saveResource({
          id: ResourceId(randomUUID()), runId: run.id, siteId: site.id, ...resource, createdAt: new Date().toISOString(),
        }),
      })
      const latest = this.repository.task(task.id)
      const intent = this.active.get(task.id)?.intent ?? active.intent
      const finalStatus = intent === 'pause' ? 'paused' : intent === 'cancel' ? 'cancelled' : 'completed'
      if (latest && (latest.status === 'running' || latest.status === 'pausing' || latest.status === 'cancelling')) {
        await this.repository.transitionTask(task.id, latest.revision, finalStatus)
      }
      await this.repository.updateTaskRun(run.id, current => ({ ...current, status: finalStatus, finishedAt: new Date().toISOString() }))
    } catch (error) {
      const latest = this.repository.task(task.id)
      const intent = this.active.get(task.id)?.intent ?? active.intent
      const finalStatus = intent === 'pause' ? 'paused' : intent === 'cancel' ? 'cancelled' : 'failed'
      if (latest && (latest.status === 'running' || latest.status === 'pausing' || latest.status === 'cancelling')) {
        await this.repository.transitionTask(task.id, latest.revision, finalStatus)
      }
      await this.repository.updateTaskRun(run.id, current => ({
        ...current,
        status: finalStatus,
        finishedAt: new Date().toISOString(),
        failure: intent === 'run'
          ? { kind: 'navigation', code: 'run-failed', detail: error instanceof Error ? error.message : String(error), retryable: true }
          : { kind: 'cancelled', code: 'cancelled', detail: intent === 'pause' ? 'Run paused by the user' : 'Run cancelled by the user' },
      }))
    } finally {
      this.active.delete(task.id)
    }
  }

  private async removeArticles(ids: readonly ArticleId[]) {
    const articles = this.repository.articles(ids)
    const resources = this.repository.resourcesForArticles(articles)
    const deletedArticles = await this.repository.deleteArticles(ids)
    const deletedResourceIds: ResourceId[] = []
    let failedImages = 0
    for (const resource of resources) {
      try {
        if (!resource.storageRoot || !isAbsolute(resource.storageRoot)) throw new Error('resource storage root is unavailable')
        const target = resolve(resource.storageRoot, resource.relativePath)
        const child = relative(resolve(resource.storageRoot), target)
        if (child.startsWith('..') || isAbsolute(child)) throw new Error('resource path escapes its storage root')
        await unlink(target).catch(error => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        })
        deletedResourceIds.push(resource.id)
      } catch {
        failedImages += 1
      }
    }
    const deletedResources = await this.repository.deleteResources(deletedResourceIds)
    return { deletedArticles, deletedResources, failedImages }
  }
}
