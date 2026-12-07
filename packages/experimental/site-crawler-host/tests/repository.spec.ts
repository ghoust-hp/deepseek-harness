import { describe, expect, it, vi } from 'vitest'
import {
  SiteId,
  TaskId,
  TaskRunId,
  ResourceId,
  RuleId,
  RuleRevisionId,
  ArticleId,
  FieldMappingId,
  apkDestinationSchema, syncTaskRecordSchema,
  SyncLogId,
  SyncTargetId,
  SyncTaskId,
  SITE_CRAWLER_CONTRACT_VERSION,
  parseCrawlRule,
  siteCrawlerResourceImageUrl,
  type AiRuleRequest,
  type CrawlerEngine,
  type ResourceRecord,
  type SiteRecord,
  type TaskRecord,
  type TaskRunRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { SiteCrawlerService } from '../src/service.ts'
import { MysqlSyncService } from '../src/mysql-sync.ts'
import { RepositoryError } from '../src/errors.ts'
import { siteCrawlerDomainSpec } from '../src/domain.ts'
import { SiteCrawlerRepository, type RepositoryTables } from '../src/repository.ts'

const { connectMysql } = vi.hoisted(() => ({ connectMysql: vi.fn() }))
vi.mock('mysql2/promise', async (importOriginal) => {
  const original = await importOriginal<{ default: object }>()
  return { default: { ...original.default, createConnection: connectMysql } }
})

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
    crawlerSettings: new MemoryTable(), requestRates: new MemoryTable(), systemSettings: new MemoryTable(),
    rewritePrompts: new MemoryTable(),
    syncTasks: new MemoryTable(), syncLogs: new MemoryTable(),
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

it('requires a collected body and finished image downloads for rewriting and a saved rewrite for synchronization', async () => {
  const { repository } = fixture()
  const timestamp = site().createdAt
  const image = { url: 'https://downloads.example/image.png', relativePath: 'pics/image.png', storageRoot: '/tmp' }
  const resourceId = ResourceId('a0d0ed7e-47ea-4080-82bc-f070d0d291d2')
  const local = siteCrawlerResourceImageUrl(resourceId)
  const publicImage = 'http://pic.example.com/uploadfile/2026/1106/image.png'
  const collected = {
    id: ArticleId('collected'), taskId: null, runId: null, siteId: site().id,
    sourceUrl: 'https://downloads.example/app/collected', title: 'Collected app',
    fields: { catType: 'Games', content: '<p>Collected body</p><picture><source srcset="/2x.png"><img data-src="../../image.png" srcset="/2x.png 2x"></picture>' },
    images: [{ ...image, status: 'done' as const }],
    rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: timestamp,
  }
  const failed = {
    ...collected, id: ArticleId('failed'), sourceUrl: 'https://downloads.example/app/failed', title: 'Failed app',
    fields: { catType: 'Tools', content: '<p>Incomplete body</p>' },
    collectionStatus: 'failed' as const, collectionError: 'Navigation failed with HTTP 404',
  }
  await repository.saveArticle(collected)
  await repository.saveResource({
    id: resourceId, runId: TaskRunId('run'), siteId: collected.siteId, kind: 'image',
    sourceUrl: image.url, detailUrl: collected.sourceUrl, relativePath: 'Game/pics/2026/1106/image.png',
    storageRoot: image.storageRoot, sizeBytes: 1, sha256: 'a'.repeat(64), createdAt: timestamp,
  })
  await repository.saveArticleFailure(failed)
  const pendingImages = {
    ...collected, id: ArticleId('pending'), sourceUrl: 'https://downloads.example/app/pending',
    images: [{ ...image, status: 'pending' as const }], rewriteStatus: 'done' as const, rewrittenContent: '<p>Earlier rewrite</p>',
  }
  const failedImages = {
    ...pendingImages, id: ArticleId('image-failed'), sourceUrl: 'https://downloads.example/app/image-failed',
    images: [{ ...image, status: 'failed' as const }],
  }
  const raw = { ...collected, id: ArticleId('raw'), sourceUrl: 'https://downloads.example/app/raw' }
  const emptyRewrite = { ...collected, id: ArticleId('empty-rewrite'), sourceUrl: 'https://downloads.example/app/empty-rewrite', rewriteStatus: 'done' as const, rewrittenContent: '  ' }
  for (const article of [pendingImages, failedImages, raw, emptyRewrite]) await repository.saveArticle(article)
  const promptId = 'a45817ac-7b50-4695-8f8a-61c159313199'
  await repository.saveRewritePrompts({ prompts: [{ id: promptId, name: 'Game', type: 'game', content: '{content}', createdAt: timestamp }] })
  const targetId = SyncTargetId('target')
  await repository.saveSyncTarget({
    id: targetId, name: 'Destination', host: 'localhost', port: 3306,
    database: 'articles', username: 'sync', password: '', imageOrigin: 'http://pic.example.com', createdAt: timestamp, updatedAt: timestamp,
  })
  await repository.saveFieldMapping({
    id: FieldMappingId('main'), targetId, table: 'v9_download_cg', fields: { title: 'title' },
    createdAt: timestamp, updatedAt: timestamp,
  })
  await repository.saveFieldMapping({
    id: FieldMappingId('body'), targetId, table: 'v9_download_cg_data', fields: { content: 'rewrite:content', original: 'fields.content' },
    createdAt: timestamp, updatedAt: timestamp,
  })
  const execute = vi.fn(async (_sql: string, _values: readonly (string | number)[]) => [{ insertId: 1 }])
  connectMysql.mockResolvedValue({
    query: async (sql: string) => [sql.includes('v9_category') ? [{ catid: 7, catname: 'Games' }] : []],
    execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, end: async () => {},
  })
  const unused = async (): Promise<never> => { throw new Error('Unexpected engine method') }
  const engine: CrawlerEngine = {
    setDetailConcurrency: () => {}, testRule: unused, testListSource: unused, testDetailSource: unused,
    downloadImage: unused, run: unused, pause: unused, cancel: unused,
  }
  const generate = vi.fn(async () => `<p>Saved rewrite</p><img src="${image.url}">`)
  const service = new SiteCrawlerService(repository, engine, {} as never, {} as never, generate)
  const syncTaskId = SyncTaskId('sync')
  const syncTask = {
    id: syncTaskId, name: 'Selected apps', targetId,
    scope: { mode: 'fixed' as const, articleIds: [collected, failed, pendingImages, failedImages, raw, emptyRewrite].map(article => article.id) },
    categoryId: 7, categoryName: 'Games', categoryMappings: [{ sourceCategory: 'Games', targetCategoryId: 7, targetCategoryName: 'Games' }],
    status: 'queued' as const, total: 0, processed: 0, succeeded: 0, failed: 0, skipped: 0, detail: '',
    createdAt: timestamp, updatedAt: timestamp, startedAt: null, finishedAt: null,
  }
  try {
    await expect(service.rewriteArticle(failed.id, promptId, 'game')).rejects.toMatchObject({
      code: 'invalid-transition', message: '正文采集失败，请先重试采集',
    })
    await expect(service.rewriteArticle(pendingImages.id, promptId, 'game')).rejects.toThrow('图片还在下载')
    await expect(service.rewriteArticle(failedImages.id, promptId, 'game')).rejects.toThrow('图片下载失败')
    expect(generate).not.toHaveBeenCalled()
    await expect(service.syncArticles(targetId)).rejects.toThrow('没有已完成仿写且可同步的文章')
    await expect(service.saveSyncTask(syncTask)).rejects.toThrow('没有已完成仿写且可同步的文章')
    expect(connectMysql).not.toHaveBeenCalled()
    for (const invalid of ['说明\n```html\n<p>正文</p>\n```', '说明<p>正文</p>', '<p>正文</p>说明', '<p></p>']) {
      generate.mockResolvedValueOnce(invalid)
      await expect(service.rewriteArticle(collected.id, promptId, 'game')).rejects.toThrow('正文 HTML 片段')
      expect(repository.articles([collected.id])[0]?.rewrittenContent).toBe(collected.rewrittenContent)
    }
    await expect(service.rewriteArticle(collected.id, promptId, 'game')).resolves.toMatchObject({
      rewriteStatus: 'done', rewrittenContent: `<p>Saved rewrite</p><img src="${local}">`,
    })
    expect(generate).toHaveBeenCalledWith(`<p>Collected body</p><picture><img src="${local}"></picture>`, expect.any(AbortSignal))
    expect(service.listArticlesPage(1, 1, null, collected.sourceUrl).items[0]?.fields.content)
      .toBe(`<p>Collected body</p><picture><img src="${local}"></picture>`)
    await expect(service.syncArticles(targetId)).resolves.toMatchObject({ run: { inserted: 2, failed: 0 } })
    await service.saveSyncTask(syncTask)
    await service.startSyncTask(syncTaskId)
  } finally {
    await service.close()
    connectMysql.mockReset()
  }
  expect(execute.mock.calls.map(([, values]) => values)).toEqual([
    ['Collected app'], [`<p>Saved rewrite</p><img src="${publicImage}">`, `<p>Collected body</p><picture><img src="${publicImage}"></picture>`],
    ['Collected app'], [`<p>Saved rewrite</p><img src="${publicImage}">`, `<p>Collected body</p><picture><img src="${publicImage}"></picture>`],
  ])
  expect(repository.listSyncLogsPage(syncTaskId, 1, 10)).toMatchObject({ total: 1, items: [{ articleId: collected.id, status: 'succeeded' }] })
})

it.each(['disabled', 'new', 'existing', 'prefix-new', 'prefix-existing', 'ftp-failure', 'missing'] as const)('synchronizes the selected APK destination for %s', async mode => {
  const { repository } = fixture()
  const now = site().createdAt
  const targetId = SyncTargetId('mysql')
  const app = {
    id: ArticleId('game'), siteId: site().id, taskId: null, runId: null, sourceUrl: 'https://games.example/game', title: 'Game',
    fields: { apptitle: '黄梅迷app', content: 'Game', downloadUrl: 'https://imtt.dd.qq.com/game.apk' },
    rewriteStatus: 'done' as const, rewrittenContent: 'Rewritten', rewritePrompt: '', createdAt: now,
  }
  await repository.saveArticle(app)
  const resource: ResourceRecord = {
    id: ResourceId('game-apk'), runId: TaskRunId('run'), siteId: app.siteId, detailUrl: app.sourceUrl, sourceUrl: app.fields.downloadUrl,
    kind: 'apk', relativePath: 'local/game.apk', storageRoot: '/fixture', sha256: 'a'.repeat(64), sizeBytes: 12, createdAt: now,
  }
  await repository.saveResource({ ...resource, id: ResourceId('wrong-apk'), sourceUrl: 'https://other.example/game.apk' })
  if (mode !== 'missing') await repository.saveResource(resource)
  const prefixed = mode.startsWith('prefix-')
  const existing = mode === 'existing' || mode === 'prefix-existing'
  await repository.saveSyncTarget({ apkDownloadPrefix: prefixed ? 'https://example.com/download/common/' : undefined, id: targetId, name: 'Fixture', host: 'localhost', port: 3306, database: 'fixture', username: '', password: '', createdAt: now, updatedAt: now })
  await repository.saveFieldMapping({ id: FieldMappingId('main'), table: 'v9_download_cg', targetId, fields: { title: 'title' }, createdAt: now, updatedAt: now })
  await repository.saveFieldMapping({ id: FieldMappingId('data'), table: 'v9_download_cg_data', targetId, fields: { downfiles: 'resource:apk', original: 'fields.downloadUrl' }, createdAt: now, updatedAt: now })
  const destination = apkDestinationSchema.parse({ ftpId: '56ac31dd-e841-480d-a7c8-f3de80dd6f6a', root: '/uploads', directory: ['android'] })
  const task = syncTaskRecordSchema.parse({
    id: 'sync', name: 'Fixture', targetId, scope: { mode: 'fixed', articleIds: [app.id] }, categoryId: 7, categoryName: 'Games',
    ...(mode === 'disabled' ? {} : { apkDestination: destination }), status: 'queued', total: 0, processed: 0, succeeded: 0, failed: 0, skipped: 0,
    detail: '', startedAt: null, finishedAt: null, createdAt: now, updatedAt: now,
  })
  expect(siteCrawlerDomainSpec.tables.sync_tasks.valueSchema.parse(task)).toEqual(task)
  await repository.saveSyncTask(task)
  const remote = '/uploads/android/game.apk'
  const mapped = prefixed ? JSON.stringify({ 0: { fileurl: 'https://example.com/download/common/game.apk', filename: '黄梅迷app' } }) : remote
  const upload = vi.fn(async () => { if (mode === 'ftp-failure') throw new Error('FTP 550'); return remote })
  const execute = vi.fn(async (_sql: string, _values: readonly (string | number)[]) => [{ insertId: 8, affectedRows: 1 }])
  connectMysql.mockResolvedValueOnce({
    query: async (sql: string) => [sql.includes('v9_category') ? [{ catid: 7 }] : existing ? [{ id: 8 }] : []],
    execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, end: async () => {},
  })
  await new MysqlSyncService(repository, upload).executeTask(task)
  const failure = mode === 'ftp-failure' || mode === 'missing'
  expect(repository.syncTask(task.id)?.status).toBe(failure ? 'failed' : 'completed')
  if (mode === 'disabled' || mode === 'missing') expect(upload).not.toHaveBeenCalled()
  else expect(upload).toHaveBeenCalledWith(destination, resource, prefixed)
  if (failure) expect(execute).not.toHaveBeenCalled()
  else if (existing) {
    expect(execute.mock.calls).toEqual([['UPDATE `v9_download_cg_data` SET `downfiles` = ? WHERE id = ?', [mapped, 8]]])
  } else expect(execute.mock.calls[1]?.[1]).toEqual([mode === 'disabled' ? resource.relativePath : mapped, app.fields.downloadUrl])
  if (mode === 'new' || mode === 'existing') expect(repository.listSyncLogsPage(task.id, 1, 10).items[0]?.detail).toContain(remote)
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

it('restores saved site watermark settings when reading SQLite records', () => {
  const saved = {
    ...site(),
    watermarkDataUrl: 'data:image/png;base64,AA==',
    watermarkName: 'logo.png',
    watermarkPosition: 'tl',
  }
  const schema = siteCrawlerDomainSpec.tables.sites.valueSchema
  expect(schema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  expect(schema.parse(site())).toEqual(site())
})

describe('SiteCrawlerRepository', () => {
  it('finds task resources by run after the article rows are gone', async () => {
    const { repository, tables } = fixture()
    const collectionTask = task('failed')
    const run: TaskRunRecord = {
      id: TaskRunId('run_1'), taskId: collectionTask.id, attempt: 1, status: 'failed',
      startedAt: collectionTask.createdAt, finishedAt: collectionTask.updatedAt, failure: null,
    }
    const resource: ResourceRecord = {
      id: ResourceId('resource_1'), runId: run.id, siteId: collectionTask.siteId, kind: 'image',
      sourceUrl: 'https://downloads.example/image.jpg', detailUrl: 'https://downloads.example/sample',
      relativePath: 'Example/pics/2026/1121/image.jpg', storageRoot: '/tmp', sizeBytes: 5,
      sha256: 'a'.repeat(64), createdAt: collectionTask.createdAt,
    }
    await tables.tasks.put(collectionTask.id, collectionTask)
    await tables.taskRuns.put(run.id, run)
    await tables.resources.put(resource.id, resource)

    expect(repository.listArticles()).toEqual([])
    expect(repository.resourcesForTask(collectionTask.id)).toEqual([resource])
  })

  it('clears collected data while retaining site and rule configuration', async () => {
    const { repository, tables } = fixture()
    await seedConfiguration(tables)
    const collectionTask = task()
    await tables.tasks.put(collectionTask.id, collectionTask)
    const targetId = SyncTargetId('target_1')
    await repository.saveSyncTarget({ id: targetId, name: 'Target', host: 'localhost', port: 3306, database: 'cms', username: 'sync', password: '', createdAt: collectionTask.createdAt, updatedAt: collectionTask.updatedAt })

    await repository.clearCollectedData()
    await repository.clearCollectedData()

    expect(repository.listTasks()).toEqual([])
    expect(tables.sites.size).toBe(1)
    expect(tables.rules.size).toBe(1)
    expect(tables.ruleRevisions.size).toBe(1)
    expect(tables.syncTargets.size).toBe(1)
  })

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

  it('promotes a failed collection record when a retry succeeds', async () => {
    const { repository } = fixture()
    const base = {
      taskId: TaskId('task_1'), runId: null, siteId: site().id, sourceUrl: 'https://downloads.example/app/retry',
      title: 'Retry', fields: {}, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: '2026-11-04T00:00:00.000Z',
    }
    await repository.saveArticleFailure({ ...base, id: ArticleId('failed_id'), collectionStatus: 'failed', collectionError: 'HTTP 500', images: [] })
    expect(repository.hasArticle(base.siteId, base.sourceUrl)).toBe(false)
    await repository.saveArticle({ ...base, id: ArticleId('new_id'), title: 'Collected', fields: { content: 'Recovered' }, collectionStatus: 'collected', images: [] })
    expect(repository.listArticles()).toMatchObject([{ id: ArticleId('failed_id'), title: 'Collected', collectionStatus: 'collected' }])
    expect(repository.hasArticle(base.siteId, base.sourceUrl)).toBe(true)
  })

  it('migrates legacy article URLs idempotently', async () => {
    const { repository } = fixture()
    const sourceUrl = 'https://example.org/detail'
    const downloadUrl = 'https://example.org/file.apk'
    await repository.saveArticle({
      id: ArticleId('legacy'), siteId: site().id, taskId: null, runId: null, sourceUrl, title: 'App',
      fields: { link: sourceUrl, contenturl: sourceUrl, yybDownloadUrl: downloadUrl, version: '2' },
      rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: '2026-11-04T00:00:00.000Z',
    })
    await repository.recoverInterrupted()
    await repository.recoverInterrupted()
    expect(repository.listArticles()[0]?.fields).toEqual({ downloadUrl, version: '2' })
  })

  it('retains filtered metadata and promotes it on a successful retry', async () => {
    const { repository } = fixture()
    const row = {
      id: ArticleId('failed'), taskId: TaskId('owner'), runId: null, siteId: site().id, sourceUrl: 'https://downloads.example/retry',
      title: 'Retry', fields: {}, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '', createdAt: '2026-11-04T00:00:00.000Z',
    }
    await repository.saveArticleFailure({ ...row, collectionStatus: 'failed', collectionError: 'timeout' })
    await repository.saveArticle({ ...row, collectionStatus: 'filtered', filterReason: 'size', fields: { filesize: '321' } })
    expect(repository.listTaskArticlesPage(row.taskId, 1, 10, { keyword: '', contentStatus: 'filtered', imageStatus: 'all' }).items)
      .toMatchObject([{ collectionStatus: 'filtered', filterReason: 'size', fields: { filesize: '321' } }])
    expect(repository.taskArticleStats(row.taskId)).toMatchObject({ collected: 0, failedContent: 0 })
    await repository.saveArticle({ ...row, collectionStatus: 'collected' })
    expect(repository.listArticles()[0]?.filterReason).toBeUndefined()
    expect(repository.hasArticle(row.siteId, row.sourceUrl)).toBe(true)
  })

  it('stores rewritten content independently of the collected content and type', async () => {
    const { repository } = fixture()
    const id = ArticleId('article_1')
    const fields = { content: 'Original content', contentType: 'game' }
    await repository.saveArticle({
      id, taskId: null, runId: null, siteId: site().id, sourceUrl: 'https://downloads.example/game',
      title: 'Example game', fields, rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '',
      createdAt: '2026-11-04T00:00:00.000Z',
    })
    await repository.saveArticleRewrite(id, 'done', 'Rewritten content', 'Game prompt')
    expect(repository.listArticles()).toMatchObject([
      { id, fields, rewrittenContent: 'Rewritten content', rewritePrompt: 'Game prompt', rewriteStatus: 'done' },
    ])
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

  it('filters task articles by content, image state, and keyword while aggregating outcomes', async () => {
    const { repository } = fixture()
    const base = {
      taskId: TaskId('task_1'), runId: null, siteId: site().id, rewriteStatus: 'raw' as const, rewrittenContent: '', rewritePrompt: '',
    }
    const collected = {
      ...base, id: ArticleId('article_ok'), sourceUrl: 'https://downloads.example/app/ok', title: 'Working game',
      fields: { title: 'Working game', content: 'Full content' }, collectionStatus: 'collected' as const,
      images: [{ url: 'https://cdn.example.com/ok.jpg', relativePath: 'pics/ok.jpg', storageRoot: '/tmp', status: 'done' as const }],
      createdAt: '2026-11-04T00:00:00.000Z',
    }
    const failed = {
      ...base, id: ArticleId('article_failed'), sourceUrl: 'https://downloads.example/app/failed', title: 'Broken game',
      fields: {}, collectionStatus: 'failed' as const, collectionError: 'Navigation failed with HTTP 500', images: [],
      createdAt: '2026-11-05T00:00:00.000Z',
    }
    await repository.saveArticle(collected)
    await repository.saveArticleFailure(failed)

    expect(repository.listTaskArticlesPage(TaskId('task_1'), 1, 10, { keyword: '', contentStatus: 'failed', imageStatus: 'all' })).toMatchObject({ items: [failed], total: 1 })
    expect(repository.listTaskArticlesPage(TaskId('task_1'), 1, 10, { keyword: 'working', contentStatus: 'all', imageStatus: 'done' })).toMatchObject({ items: [collected], total: 1 })
    expect(repository.taskArticleStats(TaskId('task_1'))).toEqual({
      collected: 1, failedContent: 1, imagesDone: 1, imagesFailed: 0, imagesPending: 0,
    })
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
    expect(repository.listRunArticles(runId)).toEqual([article])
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

  it('defaults new size limits, persists overrides and leaves legacy tasks unfiltered', async () => {
    const { tables, repository } = fixture()
    await seedConfiguration(tables)
    const fresh = await repository.saveTask(task(), null)
    expect(fresh).toMatchObject({ maxSizeMb: 300, matchYyb: false })
    const modified = await repository.saveTask({ ...fresh, revision: fresh.revision + 1, maxSizeMb: 128.5, matchYyb: true }, fresh.revision)
    expect(repository.task(fresh.id)).toMatchObject({ maxSizeMb: 128.5, matchYyb: true })
    const disabled = await repository.saveTask({ ...modified, revision: modified.revision + 1, maxSizeMb: null }, modified.revision)
    expect(disabled.maxSizeMb).toBeNull()
    const legacy = { ...task(), id: TaskId('legacy') }
    await tables.tasks.put(legacy.id, legacy)
    expect((await repository.saveTask({ ...legacy, revision: legacy.revision + 1 }, legacy.revision)).maxSizeMb).toBeUndefined()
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

  it('persists synchronization tasks and paginates per-record logs', async () => {
    const { repository, tables } = fixture()
    const timestamp = '2026-11-04T00:00:00.000Z'
    const targetId = SyncTargetId('target_1')
    const taskId = SyncTaskId('sync_task_1')
    await tables.syncTargets.put(targetId, { id: targetId, name: 'Target', host: '127.0.0.1', port: 3306, database: 'cms', username: 'root', password: '', createdAt: timestamp, updatedAt: timestamp })
    await repository.saveSyncTask({ id: taskId, name: 'Batch', targetId, scope: { mode: 'fixed', articleIds: [ArticleId('article_1')] }, categoryId: 12, categoryName: 'Android', status: 'queued', total: 0, processed: 0, succeeded: 0, failed: 0, skipped: 0, detail: '', createdAt: timestamp, updatedAt: timestamp, startedAt: null, finishedAt: null })
    await repository.saveSyncLog({ id: SyncLogId('log_1'), taskId, articleId: ArticleId('article_1'), title: 'Example', sourceUrl: 'https://downloads.example/1', categoryId: 12, contentId: 21, status: 'succeeded', detail: '', createdAt: timestamp })
    expect(repository.listSyncTasks()).toHaveLength(1)
    expect(repository.listSyncLogsPage(taskId, 1, 10)).toMatchObject({ total: 1, items: [{ contentId: 21 }] })
    expect(repository.getArticleSyncStatus(ArticleId('article_1'))).toEqual({ status: 'succeeded', database: 'cms' })
    expect(repository.getArticleSyncStatus(ArticleId('other_article'))).toEqual({ status: 'unsynced', database: null })
    await repository.saveSyncLog({ id: SyncLogId('log_2'), taskId, articleId: ArticleId('article_1'), title: 'Example', sourceUrl: 'https://downloads.example/1', categoryId: 12, contentId: null, status: 'failed', detail: 'Insert failed', createdAt: '2026-11-05T00:00:00.000Z' })
    expect(repository.getArticleSyncStatus(ArticleId('article_1'))).toEqual({ status: 'failed', database: 'cms' })
    await repository.clearSyncLogs(taskId)
    expect(repository.listSyncLogsPage(taskId, 1, 10).total).toBe(0)
    expect(repository.getArticleSyncStatus(ArticleId('article_1'))).toEqual({ status: 'unsynced', database: null })
  })
})


it('repairs a browser rule, retries validation, and keeps the successful result as a draft', async () => {
  const { repository, tables } = fixture()
  const savedSite = site()
  await tables.sites.put(savedSite.id, savedSite)
  const first = { body: '<a class="advance">Next</a>', url: savedSite.baseUrl }
  const second = { body: 'second', url: savedSite.baseUrl + '/2' }
  const sampleAiRule = vi.fn<NonNullable<CrawlerEngine['sampleAiRule']>>(async (_site, draft, _settings, _signal, firstPageOnly) => {
    if (firstPageOnly) return [first]
    if (draft.kind === 'click' && draft.nextPageSelector === '.advance') return [first, second]
    throw new Error('未找到下一页')
  })
  const unused = async (): Promise<never> => { throw new Error('Unexpected engine method') }
  const engine: CrawlerEngine = {
    setDetailConcurrency: () => {},
    testRule: unused,
    testListSource: unused,
    testDetailSource: unused,
    downloadImage: unused,
    run: unused,
    pause: unused,
    cancel: unused,
    sampleAiRule,
    extractAiRule: (extraction, sample) => [{
      title: 'Title', url: extraction.kind === 'list' && extraction.items === '.wrong' ? first.url : sample.url,
    }],
  }
  const recipe = {
    kind: 'list', items: '.wrong', nextPageSelector: '.advance',
    title: { selector: 'h2', read: 'text' }, url: { selector: 'a', read: 'attribute', attribute: 'href' },
  }
  const generate = vi.fn<(prompt: string, signal: AbortSignal) => Promise<string>>()
    .mockResolvedValueOnce(JSON.stringify(recipe))
    .mockResolvedValueOnce(JSON.stringify({ ...recipe, items: '.entries', nextPageSelector: '.incorrect' }))
  const service = new SiteCrawlerService(repository, engine, {} as never, {} as never, generate)
  const request: AiRuleRequest = {
    action: 'repair', siteId: savedSite.id,
    draft: { kind: 'click', url: savedSite.baseUrl, nextPageSelector: 'a.next' },
    issue: '只采集主列表',
  }
  try {
    const result = await service.buildAiRule(request)
    expect(sampleAiRule).toHaveBeenCalledTimes(3)
    expect(generate.mock.calls[0]?.[0]).toContain('只采集主列表')
    expect(generate.mock.calls[0]?.[0]).toContain('未找到下一页')
    expect(generate.mock.calls[1]?.[0]).toContain('第二页没有新的详情链接')
    expect(result).toMatchObject({ nextPageSelector: '.advance', extraction: { items: '.entries', nextPageSelector: '.advance' } })
    expect(repository.listRules()).toEqual([])
  } finally {
    await service.close()
  }
})
