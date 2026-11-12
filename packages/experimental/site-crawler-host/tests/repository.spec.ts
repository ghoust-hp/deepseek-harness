import { describe, expect, it } from 'vitest'
import {
  SiteId,
  TaskId,
  TaskRunId,
  ResourceId,
  RuleId,
  RuleRevisionId,
  ArticleId,
  SITE_CRAWLER_CONTRACT_VERSION,
  parseCrawlRule,
  type SiteRecord,
  type TaskRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { RepositoryError } from '../src/errors.ts'
import { SiteCrawlerRepository, type RepositoryTables } from '../src/repository.ts'

class MemoryTable<K extends string, V> implements KvTable<K, V> {
  private readonly records = new Map<K, V>()
  get size(): number { return this.records.size }
  get(key: K): V | undefined { return this.records.get(key) }
  entries(): IterableIterator<[K, V]> { return new Map(this.records).entries() }
  keys(): IterableIterator<K> { return new Map(this.records).keys() }
  async put(key: K, value: V): Promise<void> { this.records.set(key, value) }
  async delete(key: K): Promise<boolean> { return this.records.delete(key) }
  async deleteMany(keys: readonly K[]): Promise<number> {
    let deleted = 0
    for (const key of keys) if (this.records.delete(key)) deleted += 1
    return deleted
  }
  async update(key: K, fn: (current: V) => V): Promise<V> {
    const current = this.records.get(key)
    if (current === undefined) throw new Error('missing key')
    const next = fn(current)
    this.records.set(key, next)
    return next
  }
}

function fixture(): { repository: SiteCrawlerRepository; tables: RepositoryTables } {
  const tables: RepositoryTables = {
    sites: new MemoryTable(), rules: new MemoryTable(), ruleRevisions: new MemoryTable(), tasks: new MemoryTable(),
    taskRuns: new MemoryTable(), crawlRequests: new MemoryTable(), resources: new MemoryTable(), articles: new MemoryTable(),
    syncTargets: new MemoryTable(), fieldMappings: new MemoryTable(), syncRuns: new MemoryTable(),
  }
  return { repository: new SiteCrawlerRepository(tables), tables }
}

const site = (revision = 0): SiteRecord => ({
  id: SiteId('site_1'), revision, name: 'Example', baseUrl: 'https://downloads.example', allowedHosts: [], notes: '', enabled: true,
  createdAt: '2026-11-04T00:00:00.000Z', updatedAt: '2026-11-04T00:00:00.000Z',
})

const task = (status: TaskRecord['status'] = 'queued'): TaskRecord => ({
  id: TaskId('task_1'), siteId: SiteId('site_1'), listRuleId: RuleId('rule_1'), detailRuleId: RuleId('rule_1'), revision: 0,
  name: 'Example pages', startPage: 1, endPage: 2, storageRoot: '', status,
  collected: 0, total: 0, skipped: 0,
  createdAt: '2026-11-04T00:00:00.000Z', updatedAt: '2026-11-04T00:00:00.000Z',
})

async function seedConfiguration(tables: RepositoryTables): Promise<void> {
  const now = '2026-11-04T00:00:00.000Z'
  await tables.sites.put(site().id, site())
  await tables.rules.put(RuleId('rule_1'), {
    id: RuleId('rule_1'), siteId: site().id, revision: 0, name: 'Rule', activeRevisionId: RuleRevisionId('revision_1'), createdAt: now, updatedAt: now,
  })
  await tables.ruleRevisions.put(RuleRevisionId('revision_1'), {
    id: RuleRevisionId('revision_1'), ruleId: RuleId('rule_1'), number: 1, testedAt: null, createdAt: now,
    rule: parseCrawlRule({
      version: SITE_CRAWLER_CONTRACT_VERSION, mode: 'http',
      list: { urlTemplate: 'https://downloads.example/{page}', itemSelector: '.item', link: { selector: 'a', required: true } },
      detail: { sampleUrl: 'https://downloads.example/sample', fields: { title: { selector: 'h1', required: true } } },
    }),
  })
}

describe('SiteCrawlerRepository', () => {
  it('creates and updates records with optimistic revisions', async () => {
    const { repository } = fixture()
    await repository.saveSite(site(), null)
    await expect(repository.saveSite(site(), null)).rejects.toMatchObject({ code: 'already-exists' })
    await expect(repository.saveSite(site(1), 5)).rejects.toMatchObject({ code: 'revision-conflict' })
    expect(await repository.saveSite(site(1), 0)).toEqual(site(1))
  })

  it('paginates persisted rules and deletes their revisions', async () => {
    const { repository, tables } = fixture()
    await seedConfiguration(tables)
    expect(repository.listRulesPage(1, 10, site().id)).toMatchObject({ total: 1, page: 1, pageSize: 10 })
    await repository.deleteRule(RuleId('rule_1'), 0)
    expect(repository.listRulesPage(1, 10, null).total).toBe(0)
    expect(tables.ruleRevisions.size).toBe(0)
  })

  it('normally overwrites a rule without retaining configuration versions', async () => {
    const { repository, tables } = fixture()
    await seedConfiguration(tables)
    const current = repository.listRuleRevisions()[0]!
    const replacement = { ...current, id: RuleRevisionId('revision_current'), number: 1, pythonCode: 'print("persisted")' }
    const saved = await repository.saveRuleConfiguration({ ...repository.listRules()[0]!, name: 'Updated', revision: 99 }, replacement)
    expect(saved).toMatchObject({ name: 'Updated', revision: 0, activeRevisionId: 'revision_current' })
    expect(repository.listRuleRevisions()).toEqual([replacement])
    expect(repository.listRuleRevisions()[0]?.pythonCode).toBe('print("persisted")')
  })

  it('keeps multiple list and detail rules for the same site', async () => {
    const { repository, tables } = fixture()
    await tables.sites.put(site().id, site())
    const timestamp = '2026-11-04T00:00:00.000Z'
    const baseRevision = {
      number: 1,
      testedAt: timestamp,
      createdAt: timestamp,
      rule: parseCrawlRule({
        version: SITE_CRAWLER_CONTRACT_VERSION,
        mode: 'http',
        list: { urlTemplate: 'https://downloads.example/{page}', itemSelector: '.item', link: { selector: 'a', required: true } },
        detail: { sampleUrl: 'https://downloads.example/app', fields: { title: { selector: 'h1', required: true } } },
      }),
    }
    for (const [id, name] of [['list_a', 'List A'], ['list_b', 'List B'], ['detail_a', 'Detail A']] as const) {
      const ruleId = RuleId(id)
      const revisionId = RuleRevisionId(`${id}_current`)
      await repository.saveRuleConfiguration({
        id: ruleId, siteId: site().id, revision: 0, name, activeRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp,
      }, { ...baseRevision, id: revisionId, ruleId })
    }
    expect(repository.listRulesPage(1, 10, site().id).items.map(item => item.rule.name)).toEqual(['Detail A', 'List A', 'List B'])
  })

  it('deduplicates collected detail records by site and detail URL', async () => {
    const { repository } = fixture()
    const article = { id: ArticleId('article_1'), taskId: TaskId('task_1'), runId: null, siteId: site().id, sourceUrl: 'https://downloads.example/app/1', title: 'One', fields: { title: 'One' }, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: '2026-11-04T00:00:00.000Z' }
    await repository.saveArticle(article)
    await repository.saveArticle({ ...article, id: ArticleId('article_2'), title: 'Duplicate' })
    expect(repository.listArticles()).toEqual([article])
    expect(repository.hasArticle(site().id, article.sourceUrl)).toBe(true)
  })

  it('paginates, searches, and bulk deletes collected articles', async () => {
    const { repository } = fixture()
    const first = { id: ArticleId('article_1'), taskId: TaskId('task_1'), runId: null, siteId: site().id, sourceUrl: 'https://downloads.example/app/1', title: 'First', fields: { apkpgname: 'com.example.first' }, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: '2026-11-04T00:00:00.000Z' }
    const second = { ...first, id: ArticleId('article_2'), sourceUrl: 'https://downloads.example/app/2', title: 'Second', fields: { product: 'Acme' }, createdAt: '2026-11-05T00:00:00.000Z' }
    await repository.saveArticle(first)
    await repository.saveArticle(second)
    expect(repository.listArticlesPage(1, 1, site().id, '')).toMatchObject({ items: [second], total: 2 })
    expect(repository.listArticlesPage(1, 10, null, 'com.example')).toMatchObject({ items: [first], total: 1 })
    expect(repository.listTaskArticlesPage(TaskId('task_1'), 1, 10)).toMatchObject({ items: [second, first], total: 2 })
    expect(repository.listTaskArticlesPage(TaskId('task_2'), 1, 10)).toMatchObject({ items: [], total: 0 })
    await expect(repository.deleteArticles([first.id, second.id])).resolves.toBe(2)
    expect(repository.listArticles()).toEqual([])
  })

  it('associates legacy articles through their resource run', async () => {
    const { repository, tables } = fixture()
    const timestamp = '2026-11-04T00:00:00.000Z'
    const taskId = TaskId('task_legacy')
    const runId = TaskRunId('run_legacy')
    const sourceUrl = 'https://downloads.example/app/legacy'
    await tables.taskRuns.put(runId, { id: runId, taskId, attempt: 1, status: 'completed', startedAt: timestamp, finishedAt: timestamp, failure: null })
    await tables.resources.put(ResourceId('resource_legacy'), { id: ResourceId('resource_legacy'), runId, siteId: site().id, kind: 'image', sourceUrl: 'https://downloads.example/image.png', detailUrl: sourceUrl, relativePath: 'pics/image.png', storageRoot: '/tmp', sizeBytes: 1, sha256: 'a'.repeat(64), createdAt: timestamp })
    const article = { id: ArticleId('article_legacy'), taskId: null, runId: null, siteId: site().id, sourceUrl, title: 'Legacy', fields: { title: 'Legacy' }, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: timestamp }
    await repository.saveArticle(article)
    expect(repository.listTaskArticlesPage(taskId, 1, 10)).toMatchObject({ items: [article], total: 1 })
  })

  it('deletes an unreferenced site and rejects stale or referenced deletion', async () => {
    const { repository, tables } = fixture()
    await repository.saveSite(site(), null)
    await expect(repository.deleteSite(site().id, 2)).rejects.toMatchObject({ code: 'revision-conflict' })
    await seedConfiguration(tables)
    await expect(repository.deleteSite(site().id, 0)).rejects.toMatchObject({ code: 'invalid-transition' })
    await tables.rules.delete(RuleId('rule_1'))
    await repository.deleteSite(site().id, 0)
    expect(repository.listSites()).toEqual([])
  })

  it('enforces task lifecycle transitions', async () => {
    const { repository, tables } = fixture()
    await seedConfiguration(tables)
    await repository.saveTask(task(), null)
    const running = await repository.transitionTask(TaskId('task_1'), 0, 'running')
    expect(running.status).toBe('running')
    await expect(repository.transitionTask(TaskId('task_1'), 1, 'queued')).rejects.toBeInstanceOf(RepositoryError)
  })

  it('marks process-owned work interrupted while retaining records', async () => {
    const { repository, tables } = fixture()
    await seedConfiguration(tables)
    await tables.tasks.put(task('running').id, task('running'))
    expect(await repository.recoverInterrupted()).toBe(1)
    expect(repository.listTasks()[0]?.status).toBe('interrupted')
  })
})
