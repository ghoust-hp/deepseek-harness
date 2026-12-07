/** Column-backed site settings, rules, tasks and synchronization records. */
import { isDeepStrictEqual } from 'node:util'
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite'
import type { DomainTableSpec, KvTable } from '@deepseek-ai/dsh-storage-domain'
import { metadataColumns, type MetadataColumn } from './metadata-columns.ts'
import { crawlerColumnDomain, siteCrawlerDomainSpec } from './domain.ts'
import type { RepositoryTables } from './repository.ts'
import { columnTable, transaction } from './collection-store.ts'

type TableName = keyof typeof metadataColumns
const sqlTypes = { text: 'TEXT', json: 'TEXT', integer: 'INTEGER', boolean: 'INTEGER', real: 'REAL' }
const singletons = new Set<TableName>(['crawler_settings', 'request_rates', 'system_settings', 'rewrite_prompts'])

function openTable<K extends string, V>(db: DatabaseSync, name: TableName, spec: DomainTableSpec<K,V>): KvTable<K,V> {
  const table = 'u_site_crawler_' + name
  const columns: readonly MetadataColumn[] = metadataColumns[name]
  const singleton = singletons.has(name)
  const scalar = name === 'request_rates' ? 'requestsPerMinute' : name === 'system_settings' ? 'requestTimeoutSeconds' : undefined
  const legacy = db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get(table, 'value')
  if (legacy) db.exec(`ALTER TABLE ${table} RENAME TO ${table}_legacy`)
  const definitions = columns.map(col => {
    const constraint = col.name === 'id' ? ' PRIMARY KEY' : col.optional || col.nullable ? '' : ' NOT NULL'
    return `"${col.name}" ${sqlTypes[col.kind]}${constraint}`
  })
  const names = columns.map(col => col.name)
  if (name === 'tasks') {
    definitions.push('hasMaxSizeMb INTEGER NOT NULL CHECK(hasMaxSizeMb IN (0,1))')
    names.push('hasMaxSizeMb')
  }
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${definitions.join(', ')}) STRICT`)
  if (name === 'sync_targets' && !db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get(table, 'apkDownloadPrefix')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN apkDownloadPrefix TEXT`)
  }
  const insert = db.prepare(`INSERT INTO ${table} (${names.map(n => '"' + n + '"').join(',')}) VALUES (${names.map(() => '?').join(',')})`)
  function write(value: unknown, key: string) {
    const record = scalar ? { [scalar]: value } : value
    if (!record || typeof record !== 'object') throw new Error('Invalid record in ' + table)
    if (!singleton && Reflect.get(record, 'id') !== key) throw new Error('Mismatched record ID in ' + table)
    const values: SQLInputValue[] = columns.map(col => {
      if (col.name === 'id') return key
      const field = Reflect.get(record, col.name)
      if (field == null) return null
      if (col.kind === 'json') return JSON.stringify(field)
      if (col.kind === 'boolean') return Number(field)
      return field
    })
    if (name === 'tasks') values.push(Number(Reflect.get(record, 'maxSizeMb') !== undefined))
    insert.run(...values)
  }
  function unpack(row: Record<string, SQLOutputValue>) {
    if (scalar) return row[scalar]
    const record: Record<string, unknown> = {}
    for (const col of columns) {
      if (singleton && col.name === 'id') continue
      const value = row[col.name]
      if (value === null && col.optional && !(col.name === 'maxSizeMb' && row.hasMaxSizeMb)) continue
      if (value !== null && col.kind === 'json') record[col.name] = JSON.parse(String(value))
      else if (value !== null && col.kind === 'boolean') record[col.name] = Boolean(value)
      else record[col.name] = value
    }
    return record
  }
  if (legacy) {
    const read = db.prepare(`SELECT * FROM ${table} WHERE id=?`)
    for (const row of db.prepare(`SELECT key,value FROM ${table}_legacy`).iterate()) {
      const raw = JSON.parse(String(row.value))
      spec.valueSchema.parse(raw)
      write(raw, String(row.key))
      if (!isDeepStrictEqual(raw, unpack(read.get(String(row.key))!))) throw new Error('Migration field mismatch in ' + table + ' at ' + row.key)
    }
    db.exec(`DROP TABLE ${table}_legacy`)
  }
  return columnTable(db, table, row => spec.valueSchema.parse(unpack(row)), (value, key) => write(spec.valueSchema.parse(value), key))
}

/** Migrate all metadata tables and advance the stored domain version together.
 * @param db - Open crawler database with storage unit metadata initialized.
 * @returns Column-backed repository handles.
 */
export function openMetadataTables(db: DatabaseSync): Omit<RepositoryTables, 'articles' | 'resources' | 'findArticle' | 'hasCollectedArticle'> {
  return transaction(db, () => {
    const stored = db.prepare('SELECT version FROM units WHERE name=?').get(crawlerColumnDomain.name)
    if (!stored || ![...crawlerColumnDomain.compatibleVersions, crawlerColumnDomain.version].includes(Number(stored.version))) {
      throw new Error('Incompatible or missing site crawler database version')
    }
    const specs = siteCrawlerDomainSpec.tables
    const tables = {
      sites: openTable(db, 'sites', specs.sites),
      rules: openTable(db, 'rules', specs.rules),
      ruleRevisions: openTable(db, 'rule_revisions', specs.rule_revisions),
      tasks: openTable(db, 'tasks', specs.tasks),
      taskRuns: openTable(db, 'task_runs', specs.task_runs),
      crawlRequests: openTable(db, 'crawl_requests', specs.crawl_requests),
      syncTargets: openTable(db, 'sync_targets', specs.sync_targets),
      fieldMappings: openTable(db, 'field_mappings', specs.field_mappings),
      syncRuns: openTable(db, 'sync_runs', specs.sync_runs),
      syncTasks: openTable(db, 'sync_tasks', specs.sync_tasks),
      syncLogs: openTable(db, 'sync_logs', specs.sync_logs),
      crawlerSettings: openTable(db, 'crawler_settings', specs.crawler_settings),
      requestRates: openTable(db, 'request_rates', specs.request_rates),
      systemSettings: openTable(db, 'system_settings', specs.system_settings),
      rewritePrompts: openTable(db, 'rewrite_prompts', specs.rewrite_prompts),
    }
    db.prepare('UPDATE units SET version=? WHERE name=? AND version<>?').run(crawlerColumnDomain.version, crawlerColumnDomain.name, crawlerColumnDomain.version)
    return tables
  })
}
