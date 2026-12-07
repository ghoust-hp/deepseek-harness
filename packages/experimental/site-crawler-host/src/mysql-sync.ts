/** MySQL 5.7 target inspection and bounded article synchronization. */
import { randomUUID } from 'node:crypto'
import { win32 } from 'node:path'
import mysql, { type ConnectionOptions, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise'
import { canSynchronizeArticle, SyncLogId, SyncRunId, type ArticleRecord, type FieldMappingRecord, type MysqlCategory, type MysqlColumn, type SiteCrawlerFtp, type SyncResult, type SyncTargetId, type SyncTargetRecord, type SyncTaskRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { RepositoryError } from './errors.ts'
import { SiteCrawlerRepository } from './repository.ts'
import { orderedGallery, publishArticleImages, publishedImageUrl } from './article-images.ts'

type TableRow = RowDataPacket & { TABLE_NAME: string }
type ColumnRow = RowDataPacket & { COLUMN_NAME: string; COLUMN_TYPE: string; COLUMN_COMMENT: string; IS_NULLABLE: 'YES' | 'NO'; COLUMN_DEFAULT: string | null }
const SUPPORTED_TABLES = ['v9_download_cg', 'v9_download_cg_data', 'v9_category'] as const
const MAPPING_TABLES = ['v9_download_cg', 'v9_download_cg_data'] as const

/**
 * Replace the legacy category-name mapping that cannot be inserted into MySQL's integer `catid` column.
 * @param mapping - Persisted target-table mapping.
 * @returns The original mapping, or a copy using the table's numeric default category.
 */
export function normalizeFieldMapping(mapping: FieldMappingRecord): FieldMappingRecord {
  if (mapping.table !== 'v9_download_cg' || mapping.fields.catid !== 'fields.catType') return mapping
  return { ...mapping, fields: { ...mapping.fields, catid: 'const:0' } }
}

function options(target: SyncTargetRecord): ConnectionOptions {
  return { host: target.host, port: target.port, database: target.database, user: target.username, password: target.password, connectTimeout: 10_000, charset: 'UTF8_GENERAL_CI' }
}

function basicArticleValue(article: ArticleRecord, source: string): string {
  if (source.startsWith('const:')) return source.slice(6)
  if (source === 'unix:createdAt') return String(Math.floor(new Date(article.createdAt).getTime() / 1000))
  if (source === 'unix:now') return String(Math.floor(Date.now() / 1000))
  if (source === 'rewrite:content') return article.rewrittenContent
  if (source === 'sourceUrl') return article.sourceUrl
  if (source === 'title') return article.title
  if (source === 'createdAt') return article.createdAt
  const key = source.startsWith('fields.') ? source.slice(7) : source
  const value = article.fields[key]
  return typeof value === 'string' ? value : value?.join(',') ?? ''
}

function articleCategory(article: ArticleRecord): string {
  const value = article.fields.catType
  return (typeof value === 'string' ? value : value?.[0] ?? '').trim() || '未分类'
}

/** Owns live MySQL connections; every operation closes its connection before settling. */
export class MysqlSyncService {
  constructor(private readonly repository: SiteCrawlerRepository, private readonly uploadApk: SiteCrawlerFtp['uploadApk']) {}

  async test(target: SyncTargetRecord): Promise<readonly string[]> {
    const saved = this.repository.syncTarget(target.id)
    const resolved = { ...target, password: target.password || saved?.password || '' }
    const connection = await mysql.createConnection(options(resolved))
    try {
      const [rows] = await connection.query<TableRow[]>(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME', [resolved.database],
      )
      const available = new Set(rows.map(row => row.TABLE_NAME))
      return SUPPORTED_TABLES.filter(table => available.has(table))
    } finally { await connection.end() }
  }

  async columns(targetId: SyncTargetId, table: string): Promise<readonly MysqlColumn[]> {
    if (!MAPPING_TABLES.includes(table as typeof MAPPING_TABLES[number])) throw new RepositoryError('invalid-transition', `Table ${table} is not supported`)
    const target = this.requireTarget(targetId)
    const connection = await mysql.createConnection(options(target))
    try {
      const [rows] = await connection.query<ColumnRow[]>(
        'SELECT COLUMN_NAME, COLUMN_TYPE, COLUMN_COMMENT, IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [target.database, table],
      )
      return rows.map(row => ({ name: row.COLUMN_NAME, type: row.COLUMN_TYPE, comment: row.COLUMN_COMMENT, nullable: row.IS_NULLABLE === 'YES', defaultValue: row.COLUMN_DEFAULT }))
    } finally { await connection.end() }
  }

  async categories(targetId: SyncTargetId): Promise<readonly MysqlCategory[]> {
    const connection = await mysql.createConnection(options(this.requireTarget(targetId)))
    try {
      const [rows] = await connection.query<(RowDataPacket & { catid: number; catname: string; parentid: number })[]>(
        'SELECT catid, catname, parentid FROM v9_category ORDER BY listorder, catid',
      )
      return rows.map(row => ({ id: Number(row.catid), name: row.catname, parentId: Number(row.parentid) }))
    } finally { await connection.end() }
  }

  async synchronize(targetId: SyncTargetId): Promise<SyncResult> {
    const target = this.requireTarget(targetId)
    const articles = this.repository.listArticles().filter(canSynchronizeArticle)
    if (!articles.length) throw new RepositoryError('invalid-transition', '没有已完成仿写且可同步的文章')
    const persistedMappings = this.repository.listFieldMappings().filter(mapping => mapping.targetId === targetId)
    const normalizedMappings = persistedMappings.map(normalizeFieldMapping)
    const mappings = [...normalizedMappings]
      .sort((left, right) => MAPPING_TABLES.indexOf(left.table as typeof MAPPING_TABLES[number]) - MAPPING_TABLES.indexOf(right.table as typeof MAPPING_TABLES[number]))
    if (mappings.length !== 2 || !MAPPING_TABLES.every(table => mappings.some(mapping => mapping.table === table))) {
      throw new RepositoryError('missing-record', 'Both v9_download_cg and v9_download_cg_data mappings are required')
    }
    for (const [index, mapping] of normalizedMappings.entries()) {
      if (mapping !== persistedMappings[index]) await this.repository.saveFieldMapping(mapping)
    }
    const connection = await mysql.createConnection(options(target))
    let inserted = 0
    let failed = 0
    let firstFailure = ''
    try {
      for (const article of articles) {
        await connection.beginTransaction()
        try {
          let contentId = 0
          for (const mapping of mappings) {
            const result = await this.insert(connection, mapping, article, contentId, 0, target)
            if (mapping.table === 'v9_download_cg') contentId = result.insertId
          }
          await connection.commit()
          inserted += mappings.length
        } catch (error) {
          await connection.rollback()
          failed += mappings.length
          if (!firstFailure) firstFailure = error instanceof Error ? error.message : String(error)
        }
      }
    } finally { await connection.end() }
    const status = failed === 0 ? 'completed' : inserted === 0 ? 'failed' : 'partial'
    const run = { id: SyncRunId(randomUUID()), targetId, status, inserted, failed, detail: firstFailure, createdAt: new Date().toISOString() } as const
    await this.repository.saveSyncRun(run)
    return { run }
  }

  async executeTask(task: SyncTaskRecord): Promise<void> {
    const mappings = this.repository.listFieldMappings().filter(mapping => mapping.targetId === task.targetId)
      .map(normalizeFieldMapping)
      .sort((left, right) => MAPPING_TABLES.indexOf(left.table as typeof MAPPING_TABLES[number]) - MAPPING_TABLES.indexOf(right.table as typeof MAPPING_TABLES[number]))
    if (mappings.length !== 2 || !MAPPING_TABLES.every(table => mappings.some(mapping => mapping.table === table))) {
      await this.failTask(task, 'Both v9_download_cg and v9_download_cg_data mappings are required')
      return
    }
    const scope = task.scope
    const articles = (scope.mode === 'batch'
      ? this.repository.listRunArticles(scope.runId)
      : this.repository.articles(scope.articleIds))
      .filter(canSynchronizeArticle)
    if (!articles.length) {
      await this.failTask(task, '所选范围内没有已完成仿写且可同步的文章')
      return
    }
    const categoryMappings = task.categoryMappings
    if (categoryMappings?.length) {
      const mappedCategories = new Set(categoryMappings.map(mapping => mapping.sourceCategory))
      const unmapped = articles.map(articleCategory).find(category => !mappedCategories.has(category))
      if (unmapped !== undefined) {
        await this.failTask(task, `栏目「${unmapped}」未设置目标栏目，请重新选择并创建同步任务`)
        return
      }
    }
    let connection: mysql.Connection | undefined
    try {
      const target = this.requireTarget(task.targetId)
      connection = await mysql.createConnection(options(target))
      const categoryIds = task.categoryMappings?.map(mapping => mapping.targetCategoryId) ?? [task.categoryId]
      const [categoryRows] = await connection.query<(RowDataPacket & { catid: number })[]>('SELECT catid FROM v9_category WHERE catid IN (?)', [categoryIds])
      const availableCategoryIds = new Set(categoryRows.map(row => Number(row.catid)))
      const missingCategoryId = categoryIds.find(id => !availableCategoryIds.has(id))
      if (missingCategoryId !== undefined) throw new RepositoryError('missing-record', `Target category ${String(missingCategoryId)} no longer exists`)
      await this.repository.updateSyncTask(task.id, current => ({ ...current, total: articles.length, updatedAt: new Date().toISOString() }))
      for (const article of articles) await this.syncOne(connection, task, mappings, article, target)
      const current = this.repository.syncTask(task.id)!
      const status = current.failed === 0 ? 'completed' : current.succeeded === 0 ? 'failed' : 'partial'
      await this.repository.updateSyncTask(task.id, latest => ({ ...latest, status, finishedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }))
    } catch (error) {
      await this.repository.updateSyncTask(task.id, current => ({
        ...current, status: 'failed', detail: error instanceof Error ? error.message : String(error),
        finishedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      }))
    } finally { await connection?.end() }
  }

  private async failTask(task: SyncTaskRecord, detail: string): Promise<void> {
    const now = new Date().toISOString()
    await this.repository.updateSyncTask(task.id, current => ({ ...current, status: 'failed', detail, finishedAt: now, updatedAt: now }))
  }

  private async syncOne(connection: mysql.Connection, task: SyncTaskRecord, mappings: readonly FieldMappingRecord[], article: ArticleRecord, target: SyncTargetRecord): Promise<void> {
    let status: 'succeeded' | 'failed' | 'skipped' = 'succeeded'
    let detail = ''
    let contentId: number | null = null
    const sourceCategory = articleCategory(article)
    const categoryId = task.categoryMappings?.find(mapping => mapping.sourceCategory === sourceCategory)?.targetCategoryId ?? task.categoryId
    try {
      let remoteApk: string | undefined
      if (task.apkDestination) {
        const resource = this.repository.articleApk(article)
        if (!resource) throw new Error('该软件没有已下载的 APK，请先完成 APK 采集')
        remoteApk = await this.uploadApk(task.apkDestination, resource, !!target.apkDownloadPrefix)
        detail = `FTP · ${remoteApk}`
      }
      await connection.beginTransaction()
      const [existing] = await connection.query<RowDataPacket[]>(
        'SELECT id FROM v9_download_cg WHERE ori_url = ? OR contenturl = ? LIMIT 1 FOR UPDATE', [article.sourceUrl, article.sourceUrl],
      )
      if (!existing.length) {
        for (const mapping of mappings) {
          const result = await this.insert(connection, mapping, article, contentId ?? 0, categoryId, target, remoteApk)
          if (mapping.table === 'v9_download_cg') contentId = result.insertId
        }
      } else if (remoteApk !== undefined) {
        contentId = Number(existing[0]!.id)
        await this.updateApkPath(connection, mappings, contentId, this.apkValue(article, target, remoteApk))
      } else {
        status = 'skipped'
        detail = 'Target database already contains this source URL'
      }
      await connection.commit()
    } catch (error) {
      await connection.rollback().catch(() => undefined)
      status = 'failed'; detail = [detail, error instanceof Error ? error.message : String(error)].filter(Boolean).join(' · ')
    }
    const now = new Date().toISOString()
    await this.repository.saveSyncLog({
      id: SyncLogId(randomUUID()), taskId: task.id, articleId: article.id, title: article.title, sourceUrl: article.sourceUrl,
      categoryId, contentId, status, detail, createdAt: now,
    })
    await this.repository.updateSyncTask(task.id, current => ({
      ...current, processed: current.processed + 1,
      succeeded: current.succeeded + (status === 'succeeded' ? 1 : 0),
      failed: current.failed + (status === 'failed' ? 1 : 0),
      skipped: current.skipped + (status === 'skipped' ? 1 : 0),
      detail: status === 'failed' && !current.detail ? detail : current.detail, updatedAt: now,
    }))
  }

  private async updateApkPath(connection: mysql.Connection, mappings: readonly FieldMappingRecord[], contentId: number, remotePath: string): Promise<void> {
    for (const mapping of mappings) {
      const columns = Object.entries(mapping.fields).filter(([, source]) => source === 'resource:apk').map(([column]) => column)
      if (!columns.length) continue
      const assignments = columns.map(column => mysql.escapeId(column) + ' = ?').join(', ')
      const [updated] = await connection.execute<ResultSetHeader>(`UPDATE ${mysql.escapeId(mapping.table)} SET ${assignments} WHERE id = ?`, [...columns.map(() => remotePath), contentId])
      if (!updated.affectedRows) throw new Error(`目标表 ${mapping.table} 缺少对应软件记录`)
    }
  }

  private requireTarget(id: SyncTargetId): SyncTargetRecord {
    const target = this.repository.syncTarget(id)
    if (!target) throw new RepositoryError('missing-record', `Sync target ${id} does not exist`)
    return target
  }

  private apkValue(article: ArticleRecord, target: SyncTargetRecord, remotePath?: string): string {
    const path = remotePath ?? this.repository.articleApk(article)?.relativePath
    if (!path) return ''
    if (!target.apkDownloadPrefix) return path
    const name = win32.basename(path)
    const fileurl = target.apkDownloadPrefix.replace(/\/+$/u, '') + '/' + encodeURIComponent(name)
    return JSON.stringify({ 0: { fileurl, filename: basicArticleValue(article, 'fields.apptitle') } })
  }

  private articleValue(article: ArticleRecord, source: string, contentId: number, imageOrigin: string | undefined): string | number {
    if (source === 'parent:id') return contentId
    const bodySource = source === 'content:255' ? 'fields.content' : source
    if (bodySource === 'fields.content' || bodySource === 'content' || bodySource === 'rewrite:content') {
      const body = publishArticleImages(basicArticleValue(article, bodySource), article, this.repository.resourcesForArticles([article]), imageOrigin)
      return source === 'content:255' ? body.slice(0, 255) : body
    }
    if (source !== 'resource:thumb' && source !== 'resource:photos-json' && !(source === 'fields.thumb' && imageOrigin)) {
      return basicArticleValue(article, source)
    }
    const resources = this.repository.resourcesForArticles([article])
    const imageUrl = (path: string) => imageOrigin ? publishedImageUrl(path, imageOrigin) : path
    if (source === 'resource:thumb' || (source === 'fields.thumb' && imageOrigin)) {
      const thumbUrl = basicArticleValue(article, 'fields.thumb')
      const thumbnail = resources.find(resource => resource.kind === 'image' && resource.sourceUrl === thumbUrl)
      return thumbnail ? imageUrl(thumbnail.relativePath) : thumbUrl
    }
    if (source === 'resource:photos-json') {
      const title = basicArticleValue(article, 'fields.apptitle') || article.title
      const photos = orderedGallery(article, resources)
      return JSON.stringify(Object.fromEntries(photos.map((resource, index) => [String(index), { alt: `${title}${index + 1}`, url: imageUrl(resource.relativePath) }])))
    }
    return basicArticleValue(article, source)
  }

  private async insert(connection: mysql.Connection, mapping: FieldMappingRecord, article: ArticleRecord, contentId: number, categoryId: number, target: SyncTargetRecord, remoteApk?: string): Promise<ResultSetHeader> {
    const entries = Object.entries(mapping.fields)
    if (!entries.length) throw new RepositoryError('invalid-transition', `Mapping for ${mapping.table} has no fields`)
    const columns = entries.map(([column]) => mysql.escapeId(column)).join(', ')
    const placeholders = entries.map(() => '?').join(', ')
    const values = entries.map(([column, source]) => mapping.table === 'v9_download_cg' && column === 'catid'
      ? categoryId
      : source === 'resource:apk' ? this.apkValue(article, target, remoteApk) : this.articleValue(article, source, contentId, target.imageOrigin))
    const [result] = await connection.execute<ResultSetHeader>(`INSERT INTO ${mysql.escapeId(mapping.table)} (${columns}) VALUES (${placeholders})`, values)
    return result
  }
}
