/** MySQL 5.7 target inspection and bounded article synchronization. */
import { randomUUID } from 'node:crypto'
import mysql, { type ConnectionOptions, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise'
import { SyncRunId, type ArticleRecord, type FieldMappingRecord, type MysqlColumn, type SyncResult, type SyncTargetId, type SyncTargetRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { RepositoryError } from './errors.ts'
import { SiteCrawlerRepository } from './repository.ts'

type TableRow = RowDataPacket & { TABLE_NAME: string }
type ColumnRow = RowDataPacket & { COLUMN_NAME: string; COLUMN_TYPE: string; COLUMN_COMMENT: string; IS_NULLABLE: 'YES' | 'NO'; COLUMN_DEFAULT: string | null }
const SUPPORTED_TABLES = ['v9_download_cg', 'v9_download_cg_data'] as const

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
  if (source === 'content:255') return basicArticleValue(article, 'fields.content').slice(0, 255)
  if (source === 'rewrite:content') return basicArticleValue(article, 'fields.rewritten') || basicArticleValue(article, 'fields.content')
  if (source === 'sourceUrl') return article.sourceUrl
  if (source === 'title') return article.title
  if (source === 'createdAt') return article.createdAt
  const key = source.startsWith('fields.') ? source.slice(7) : source
  const value = article.fields[key]
  return typeof value === 'string' ? value : value?.join(',') ?? ''
}

/** Owns live MySQL connections; every operation closes its connection before settling. */
export class MysqlSyncService {
  constructor(private readonly repository: SiteCrawlerRepository) {}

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
    if (!SUPPORTED_TABLES.includes(table as typeof SUPPORTED_TABLES[number])) throw new RepositoryError('invalid-transition', `Table ${table} is not supported`)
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

  async synchronize(targetId: SyncTargetId): Promise<SyncResult> {
    const target = this.requireTarget(targetId)
    const persistedMappings = this.repository.listFieldMappings().filter(mapping => mapping.targetId === targetId)
    const normalizedMappings = persistedMappings.map(normalizeFieldMapping)
    const mappings = [...normalizedMappings]
      .sort((left, right) => SUPPORTED_TABLES.indexOf(left.table as typeof SUPPORTED_TABLES[number]) - SUPPORTED_TABLES.indexOf(right.table as typeof SUPPORTED_TABLES[number]))
    if (mappings.length !== 2 || !SUPPORTED_TABLES.every(table => mappings.some(mapping => mapping.table === table))) {
      throw new RepositoryError('missing-record', 'Both v9_download_cg and v9_download_cg_data mappings are required')
    }
    for (const [index, mapping] of normalizedMappings.entries()) {
      if (mapping !== persistedMappings[index]) await this.repository.saveFieldMapping(mapping)
    }
    const articles = this.repository.listArticles()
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
            const result = await this.insert(connection, mapping, article, contentId)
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

  private requireTarget(id: SyncTargetId): SyncTargetRecord {
    const target = this.repository.syncTarget(id)
    if (!target) throw new RepositoryError('missing-record', `Sync target ${id} does not exist`)
    return target
  }

  private articleValue(article: ArticleRecord, source: string, contentId: number): string | number {
    if (source === 'parent:id') return contentId
    const resources = this.repository.listResources().filter(resource => resource.detailUrl === article.sourceUrl)
    if (source === 'resource:apk') return resources.find(resource => resource.kind === 'apk' || resource.kind === 'xapk')?.relativePath ?? ''
    if (source === 'resource:thumb') {
      const thumbUrl = basicArticleValue(article, 'fields.thumb')
      return resources.find(resource => resource.sourceUrl === thumbUrl)?.relativePath ?? thumbUrl
    }
    if (source === 'resource:photos-json') {
      const thumbUrl = basicArticleValue(article, 'fields.thumb')
      const title = basicArticleValue(article, 'fields.apptitle') || article.title
      const photos = resources.filter(resource => resource.kind === 'image' && resource.sourceUrl !== thumbUrl)
      return JSON.stringify(Object.fromEntries(photos.map((resource, index) => [String(index), { alt: `${title}${index + 1}`, url: resource.relativePath }])))
    }
    return basicArticleValue(article, source)
  }

  private async insert(connection: mysql.Connection, mapping: FieldMappingRecord, article: ArticleRecord, contentId: number): Promise<ResultSetHeader> {
    const entries = Object.entries(mapping.fields)
    if (!entries.length) throw new RepositoryError('invalid-transition', `Mapping for ${mapping.table} has no fields`)
    const columns = entries.map(([column]) => mysql.escapeId(column)).join(', ')
    const placeholders = entries.map(() => '?').join(', ')
    const values = entries.map(([, source]) => this.articleValue(article, source, contentId))
    const [result] = await connection.execute<ResultSetHeader>(`INSERT INTO ${mysql.escapeId(mapping.table)} (${columns}) VALUES (${placeholders})`, values)
    return result
  }
}
