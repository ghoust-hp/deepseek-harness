/** SQLite column storage exposed through the repository's existing article and resource interfaces. */
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'
import { RuleId, SyncLogId, type ArticleRecord, type ResourceRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import type { ArticlePageFilter } from './repository.ts'
import { siteCrawlerDomainSpec } from './domain.ts'
import { collectionSchema } from './collection-schema.ts'

type Row = Record<string, SQLInputValue>
type Stored = Record<string, SQLOutputValue>
const business = new Set('title apptitle apkname apkpgname seokeyword keywords catType contentType version filesize byteType md5value product bah thumb content downloadUrl'.split(' '))

/** Roll back the complete write when an operation fails.
 * @param db - SQLite connection owning the write.
 * @param operation - Work performed while holding the write lock.
 * @returns Result after commit.
 */
export function transaction<T>(db: DatabaseSync, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function insert(db: DatabaseSync, table: string, values: Row) {
  const keys = Object.keys(values)
  db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(values))
}

function writeArticle(db: DatabaseSync, article: ArticleRecord) {
  const { title: recordTitle, fields, images, ...record } = article
  const row: Row = { recordTitle, hasImages: images === undefined ? 0 : 1 }
  for (const [key, value] of Object.entries(record)) row[key] = value ?? null
  const extras: Record<string, string | readonly string[]> = Object.create(null)
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'photos') row.photos = JSON.stringify(value)
    else if (business.has(key) && typeof value === 'string') row[key] = value
    else extras[key] = value
  }
  row.extraFields = Object.keys(extras).length ? JSON.stringify(extras) : null
  insert(db, 'crawler_articles', row)
  for (const [position, image] of (images ?? []).entries()) {
    insert(db, 'crawler_article_images', { articleId: article.id, position, url: image.url,
      storageRoot: image.storageRoot, relativePath: image.relativePath, status: image.status, error: image.error ?? null })
  }
}

function unpackResource(row: Stored): ResourceRecord {
  return siteCrawlerDomainSpec.tables.resources.valueSchema.parse({ ...row, watermarked: row.watermarked === null ? undefined : Boolean(row.watermarked) })
}

function unpackArticle(row: Stored): ArticleRecord {
  const { recordTitle, photos, hasImages, extraFields, imageRows, ...record } = row
  const fields = extraFields ? JSON.parse(String(extraFields)) : Object.create(null)
  for (const key of business) {
    if (record[key] !== null) fields[key] = record[key]
    delete record[key]
  }
  if (photos !== null) fields.photos = JSON.parse(String(photos))
  const images = hasImages ? JSON.parse(String(imageRows)) : undefined
  for (const key of ['collectionStatus','filterReason','collectionError','downloadStatus']) if (record[key] === null) delete record[key]
  return siteCrawlerDomainSpec.tables.articles.valueSchema.parse({ ...record, title: recordTitle, fields, images })
}

/** Expose id-keyed SQLite records through the repository table interface.
 * @param db - Connection used for reads and transactions.
 * @param table - Internal SQLite table name.
 * @param decode - Converts a projected row to its repository record.
 * @param write - Inserts one replacement record within the caller’s transaction.
 * @param projection - SQL columns and expressions required by the decoder.
 * @returns Repository table handle.
 */
export function columnTable<K extends string,V>(db: DatabaseSync, table: string, decode: (row: Stored) => V, write: (value: V, key: K) => void, projection = '*'): KvTable<K,V> {
  const read = db.prepare(`SELECT ${projection} FROM ${table} WHERE id=?`)
  const remove = db.prepare(`DELETE FROM ${table} WHERE id=?`)
  const get = (id: K) => { const row = read.get(id); return row && decode(row) }
  function replace(id: K, value: V) { remove.run(id); write(value,id) }
  return {
    get,
    entries() { return db.prepare(`SELECT ${projection} FROM ${table}`).all().map((row): [K,V] => [row.id as K,decode(row)]).values() },
    keys() { return db.prepare(`SELECT id FROM ${table}`).all().map(row => row.id as K).values() },
    get size() { return Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n) },
    async put(id,value) { transaction(db, () => replace(id,value)) },
    async update(id,fn) { return transaction(db, () => {
      const current = get(id)
      if (current === undefined) throw new Error(`Missing record in ${table}: ${id}`)
      const next = fn(current)
      replace(id,next)
      return next
    }) },
    async delete(id) { return Number(remove.run(id).changes) > 0 },
    async deleteMany(ids) { return transaction(db, () => ids.reduce((n,id) => n + Number(remove.run(id).changes),0)) },
  }
}

const taskArticleCondition = `(taskId=? OR (taskId IS NULL AND sourceUrl IN (
        SELECT r.detailUrl FROM crawler_resources r JOIN u_site_crawler_task_runs runs ON runs.id=r.runId WHERE runs.taskId=?)))`

const articleProjection = `*, (SELECT json_group_array(json_patch(json_object('url',url,'relativePath',relativePath,'storageRoot',storageRoot,'status',status),json_object('error',error)) ORDER BY position)
        FROM crawler_article_images WHERE articleId=crawler_articles.id) AS imageRows`

/** Initialize column storage and atomically import previous key/value records. */
export function openCollectionTables(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  db.function('crawler_text_contains', { deterministic: true }, (value, needle) =>
    Number(typeof value === 'string' && value.toLocaleLowerCase().includes(String(needle))))
  db.function('crawler_nonblank', { deterministic: true }, value =>
    Number(typeof value === 'string' && value.trim().length > 0))
  const writeResource = (r: ResourceRecord) => insert(db,'crawler_resources',{ ...r, watermarked: r.watermarked === undefined ? null : Number(r.watermarked) })
  transaction(db, () => {
    db.exec(collectionSchema)
    for (const name of ['articles','resources'] as const) {
      const old = 'u_site_crawler_' + name
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(old)) continue
      for (const {key,value} of db.prepare(`SELECT key,value FROM ${old}`).iterate()) {
        const record = JSON.parse(String(value))
        if (record.id !== key) throw new Error(`Mismatched ID in ${old}: ${key}`)
        if (name === 'articles') writeArticle(db,siteCrawlerDomainSpec.tables.articles.valueSchema.parse(record))
        else writeResource(siteCrawlerDomainSpec.tables.resources.valueSchema.parse(record))
      }
      db.exec(`DROP TABLE ${old}`)
    }
  })
  function readPage(columns: string, from: string, orderBy: string, params: SQLInputValue[], page: number, pageSize: number) {
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError('页码和每页数量必须为正整数')
    db.exec('BEGIN')
    try {
      const total = Number(db.prepare('SELECT count(*) AS total' + from).get(...params)!.total)
      const rows = db.prepare('SELECT ' + columns + from + ' ORDER BY ' + orderBy + ' LIMIT ? OFFSET ?').all(...params,pageSize,(page - 1) * pageSize)
      db.exec('COMMIT')
      return { rows, total }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return {
    articles: columnTable<ArticleRecord['id'],ArticleRecord>(db,'crawler_articles', unpackArticle, value => writeArticle(db,value),
      articleProjection),
    listManagementPage(kind: string, page: number, pageSize: number, siteId: string, keyword: string, status: string) {
      if (kind !== 'rules' && kind !== 'tasks') throw new Error('未知的列表类型')
      const conditions: string[] = []
      const params: SQLInputValue[] = []
      if (kind === 'rules') conditions.push('EXISTS (SELECT 1 FROM u_site_crawler_rule_revisions v WHERE v.id=u_site_crawler_rules.activeRevisionId)')
      if (siteId) { conditions.push('siteId=?'); params.push(siteId) }
      if (keyword.trim()) { conditions.push('crawler_text_contains(name,?)'); params.push(keyword.trim().toLocaleLowerCase()) }
      const statusCounts: Record<string, number> = {}
      if (kind === 'tasks') {
        const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
        for (const row of db.prepare('SELECT status, count(*) n FROM u_site_crawler_tasks' + where + ' GROUP BY status').all(...params)) {
          const key = String(row.status)
          const label = key === 'completed' ? 'done' : key === 'queued' ? 'pending' : key === 'interrupted' ? 'failed' : key
          statusCounts[label] = (statusCounts[label] ?? 0) + Number(row.n)
          statusCounts.all = (statusCounts.all ?? 0) + Number(row.n)
        }
      }
      if (kind === 'tasks' && status !== 'all') {
        if (status === 'failed') conditions.push("status IN ('failed','interrupted')")
        else { conditions.push('status=?'); params.push(status === 'pending' ? 'queued' : status === 'done' ? 'completed' : status) }
      }
      const table = kind === 'rules' ? 'u_site_crawler_rules' : 'u_site_crawler_tasks'
      const order = kind === 'rules' ? 'name COLLATE NOCASE,id' : 'createdAt DESC,id'
      const from = ' FROM ' + table + (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '')
      const { rows, total } = readPage('id', from, order, params, page, pageSize)
      return { ids: rows.map(row => String(row.id)), total, statusCounts }
    },
    pagedRuleIds(page: number, pageSize: number, siteId: string | null) {
      const from = ' FROM u_site_crawler_rules' + (siteId ? ' WHERE siteId=?' : '')
      const params = siteId ? [siteId] : []
      const result = readPage('id', from, 'name COLLATE NOCASE,id', params, page, pageSize)
      return { ids: result.rows.map(row => RuleId(String(row.id))), total: result.total }
    },
    pagedSyncLogIds(page: number, pageSize: number, taskId: string) {
      const result = readPage('id', ' FROM u_site_crawler_sync_logs WHERE taskId=?', 'createdAt DESC,id', [taskId], page, pageSize)
      return { ids: result.rows.map(row => SyncLogId(String(row.id))), total: result.total }
    },
    pagedResources(page: number, pageSize: number, siteId: string | null, kind: ResourceRecord['kind'] | null, keyword: string) {
      const conditions: string[] = []
      const params: SQLInputValue[] = []
      if (siteId) { conditions.push('siteId=?'); params.push(siteId) }
      if (kind) { conditions.push('kind=?'); params.push(kind) }
      const search = keyword.trim().toLocaleLowerCase()
      if (search) {
        conditions.push('(crawler_text_contains(sourceUrl,?) OR crawler_text_contains(detailUrl,?) OR crawler_text_contains(relativePath,?))')
        params.push(search, search, search)
      }
      const from = ' FROM crawler_resources' + (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '')
      const { rows, total } = readPage('*', from, 'createdAt DESC,id', params, page, pageSize)
      return { items: rows.map(unpackResource), total, page, pageSize }
    },
    taskStats(id: string) {
      const row = db.prepare(`WITH task AS (SELECT id,collectionStatus FROM crawler_articles WHERE ${taskArticleCondition})
        SELECT (SELECT count(*) FROM task WHERE coalesce(collectionStatus,'collected')='collected') AS collected,
          (SELECT count(*) FROM task WHERE collectionStatus='failed') AS failedContent,
          count(*) FILTER(WHERE status='done') AS imagesDone, count(*) FILTER(WHERE status='pending') AS imagesPending,
          count(*) FILTER(WHERE status='failed') AS imagesFailed, min(error) FILTER(WHERE status='failed') AS imageError
        FROM crawler_article_images JOIN task ON articleId=task.id`).get(id,id)!
      return { collected: Number(row.collected), failedContent: Number(row.failedContent), imagesDone: Number(row.imagesDone),
        imagesFailed: Number(row.imagesFailed), imagesPending: Number(row.imagesPending),
        ...(typeof row.imageError === 'string' ? { imageError: row.imageError } : {}) }
    },
    pageResources(articles: readonly ArticleRecord[]) {
      const pairs = articles.map(article => [article.siteId, article.sourceUrl])
      return db.prepare(`SELECT r.* FROM (SELECT DISTINCT value FROM json_each(?)) page
        JOIN crawler_resources r ON r.siteId=json_extract(page.value,'$[0]') AND r.detailUrl=json_extract(page.value,'$[1]')
        ORDER BY r.createdAt DESC`).all(JSON.stringify(pairs)).map(unpackResource)
    },
    pageArticles(page: number, pageSize: number, filter: ArticlePageFilter) {
      const conditions: string[] = []
      const params: SQLInputValue[] = []
      function match(condition: string, ...values: SQLInputValue[]) {
        conditions.push(condition)
        params.push(...values)
      }
      if (filter.siteId) match('siteId=?', filter.siteId)
      if (filter.taskId) match(taskArticleCondition, filter.taskId, filter.taskId)
      if (filter.contentStatus !== 'all') match("coalesce(collectionStatus,'collected')=?", filter.contentStatus)
      const imageRows = 'SELECT 1 FROM crawler_article_images i WHERE i.articleId=crawler_articles.id'
      if (filter.imageStatus && filter.imageStatus !== 'all') {
        match(`CASE WHEN EXISTS (${imageRows} AND status='failed') THEN 'failed'
          WHEN EXISTS (${imageRows} AND status='pending') THEN 'pending'
          WHEN EXISTS (${imageRows}) THEN 'done' ELSE 'none' END=?`, filter.imageStatus)
      }
      if (filter.rewriteStatus && filter.rewriteStatus !== 'all') {
        match("rewriteStatus=? AND coalesce(collectionStatus,'collected')='collected'", filter.rewriteStatus)
        match(`(crawler_nonblank(content) OR EXISTS(SELECT 1 FROM json_each(extraFields,'$.content') WHERE crawler_nonblank(value)))
          AND NOT EXISTS (${imageRows} AND status IN ('pending','failed'))`)
      }
      const keyword = filter.keyword.trim().toLocaleLowerCase()
      if (keyword) {
        const fields = ['recordTitle', 'sourceUrl', ...business, ...(filter.taskId ? ['collectionError'] : [])]
        const search = fields.map(field => `crawler_text_contains(${field},?)`)
        search.push("EXISTS(SELECT 1 FROM json_tree(extraFields) WHERE type='text' AND crawler_text_contains(atom,?))",
          "EXISTS(SELECT 1 FROM json_tree(photos) WHERE type='text' AND crawler_text_contains(atom,?))")
        match('(' + search.join(' OR ') + ')', ...search.map(() => keyword))
      }
      const from = ' FROM crawler_articles' + (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '')
      const { rows, total } = readPage(articleProjection, from, 'createdAt DESC,id', params, page, pageSize)
      return { items: rows.map(unpackArticle), total, page, pageSize }
    },
    findArticle(siteId: string, sourceUrl: string, taskId?: string | null) {
      const hit = db.prepare(`SELECT id FROM crawler_articles WHERE siteId=? AND sourceUrl=?
        AND (coalesce(collectionStatus,'collected')='collected' OR taskId IS NULL OR taskId=?) LIMIT 1`).get(siteId,sourceUrl,taskId ?? null)
      return hit ? this.articles.get(String(hit.id) as ArticleRecord['id']) : undefined
    },
    hasCollectedArticle(siteId: string, sourceUrl: string) {
      return Boolean(db.prepare("SELECT 1 FROM crawler_articles WHERE siteId=? AND sourceUrl=? AND coalesce(collectionStatus,'collected')='collected' LIMIT 1").get(siteId,sourceUrl))
    },
    resources: columnTable<ResourceRecord['id'],ResourceRecord>(db,'crawler_resources', unpackResource,writeResource),
  }
}
