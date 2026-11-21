/** SQLite-routed Host plugin for site-crawler state. */
import { DatabaseSync } from 'node:sqlite'
import z from '@deepseek-ai/schemastery'
import { generateRewrite } from './rewrite.ts'
import type { Context } from '@deepseek-ai/cordis'
import { siteCrawlerDomainSpec } from './domain.ts'
import { repositoryTables, SiteCrawlerRepository } from './repository.ts'
import { SiteCrawlerService } from './service.ts'

export { siteCrawlerDomainSpec } from './domain.ts'
export { RepositoryError } from './errors.ts'
export { repositoryTables, SiteCrawlerRepository, type RepositoryTables } from './repository.ts'
export { SiteCrawlerService } from './service.ts'

export const name = 'site-crawler-host'
export const inject = ['storageDomain', 'crawlerEngine', 'subprocess', 'sandbox', 'llm']

/** Provider route and generation deadline for article rewriting. */
export interface Config {
  readonly queryDatabasePath: string
  readonly rewriteProvider: string
  readonly rewriteModel: string
  readonly rewriteTimeoutSeconds: number
}

export const Config: z<Config> = z.object({
  queryDatabasePath: z.string().required(),
  rewriteProvider: z.string().required(),
  rewriteModel: z.string().required(),
  rewriteTimeoutSeconds: z.number().step(1).min(1).max(300).default(90),
})

/** Open the typed domain, recover interrupted work, and publish the Host service. */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const domain = await ctx.storageDomain.open(siteCrawlerDomainSpec)
  ctx.effect(() => () => domain.close(), 'site-crawler.domain-close')
  const repository = new SiteCrawlerRepository(repositoryTables(domain))
  await repository.recoverInterrupted()
  const service = new SiteCrawlerService(repository, ctx.crawlerEngine, ctx.subprocess, ctx.sandbox, (prompt, signal) =>
    generateRewrite(ctx.llm.stream({
      provider: config.rewriteProvider,
      model: config.rewriteModel,
      purpose: 'site-crawler-rewrite',
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      signal: AbortSignal.any([signal, AbortSignal.timeout(config.rewriteTimeoutSeconds * 1000)]),
    })))
  ctx.effect(() => () => service.close(), 'site-crawler.active-runs')
  service.queryLocalData = async sql => {
    if (sql.length > 20000 || !/^\s*(select|with|explain)\b/i.test(sql) || /;\s*\S/.test(sql.trim().replace(/;$/, ''))) throw new Error('请输入单条 SELECT 查询')
    const db = new DatabaseSync(config.queryDatabasePath, { readOnly: true })
    try {
      db.exec('PRAGMA query_only = ON')
      const statement = db.prepare(sql)
      const columns = statement.columns().map(column => column.name)
      const rows: (string | number | null)[][] = []
      for (const row of statement.iterate()) {
        if (rows.length === 500) return { columns, rows, truncated: true }
        rows.push(columns.map(column => {
          const value = row[column]
          return value === null ? null : typeof value === 'number' ? value : String(value)
        }))
      }
      return { columns, rows, truncated: false }
    } finally { db.close() }
  }
  service.resumeImages()
  ctx.provide('siteCrawler', service)
}
