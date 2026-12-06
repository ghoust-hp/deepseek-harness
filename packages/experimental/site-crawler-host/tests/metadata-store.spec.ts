import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { openMetadataTables } from '../src/metadata-store.ts'

function previousDatabase() {
  const db = new DatabaseSync(':memory:')
  db.exec("CREATE TABLE units (name TEXT PRIMARY KEY, version INTEGER NOT NULL); INSERT INTO units VALUES ('site_crawler',3)")
  db.exec('CREATE TABLE u_site_crawler_tasks (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  return db
}

const task = {
  siteId: 'site', listRuleId: 'list', detailRuleId: 'detail', revision: 1, name: 'Task',
  startPage: 1, endPage: 2, createdAt: 'yesterday', updatedAt: 'today', status: 'queued',
}

it('retains omitted, disabled and configured limits across migration, updates and reopen', async () => {
  const db = previousDatabase()
  try {
    const put = db.prepare('INSERT INTO u_site_crawler_tasks VALUES (?,?)')
    for (const [id, limit] of [['old', {}], ['disabled', { maxSizeMb: null }], ['limited', { maxSizeMb: 1.5 }]] as const) {
      put.run(id, JSON.stringify({ ...task, id, ...limit }))
    }
    const store = openMetadataTables(db)
    const records = [...store.tasks.entries()].map(([, value]) => value)
    expect(records.map(record => record.maxSizeMb)).toEqual([undefined, null, 1.5])
    const configured = records[2]!
    await store.tasks.update(configured.id, value => ({ ...value, matchYyb: false }))
    await store.requestRates.put('requests_per_minute', 30)
    const reopened = openMetadataTables(db)
    expect(reopened.tasks.get(configured.id)?.matchYyb).toBe(false)
    expect(reopened.requestRates.get('requests_per_minute')).toBe(30)
    expect(db.prepare("SELECT version FROM units WHERE name='site_crawler'").get()?.version).toBe(4)
    expect(db.prepare('SELECT maxSizeMb FROM u_site_crawler_tasks WHERE id=?').get('limited')?.maxSizeMb).toBe(1.5)
  } finally { db.close() }
})

it('rolls back the layout and version when a historical field cannot round-trip', () => {
  const db = previousDatabase()
  try {
    const value = JSON.stringify({ ...task, id: 'task', extra: true })
    db.prepare('INSERT INTO u_site_crawler_tasks VALUES (?,?)').run('task', value)
    expect(() => openMetadataTables(db)).toThrow(/field mismatch/)
    expect(db.prepare('SELECT value FROM u_site_crawler_tasks').get()?.value).toBe(value)
    expect(db.prepare('SELECT version FROM units').get()?.version).toBe(3)
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE name='u_site_crawler_sites'").get()).toBeUndefined()
  } finally { db.close() }
})
