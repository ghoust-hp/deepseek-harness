/** SQLite-routed Host plugin for site-crawler state. */
import { DatabaseSync } from 'node:sqlite'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'
import { FtpConnections } from './ftp.ts'
import { generateRewrite } from './rewrite.ts'
import type { Context } from '@deepseek-ai/cordis'
import { openCollectionTables } from './collection-store.ts'
import { openMetadataTables } from './metadata-store.ts'
import { crawlerColumnDomain } from './domain.ts'
import { SiteCrawlerRepository } from './repository.ts'
import { SiteCrawlerService } from './service.ts'

export { siteCrawlerDomainSpec } from './domain.ts'
export { RepositoryError } from './errors.ts'
export { repositoryTables, SiteCrawlerRepository, type RepositoryTables } from './repository.ts'
export { SiteCrawlerService } from './service.ts'

export const name = 'site-crawler-host'
export const inject = ['storageDomain', 'crawlerEngine', 'subprocess', 'sandbox', 'llm']

/** Provider route and generation deadline for article rewriting and crawler rules. */
export interface Config {
  readonly queryDatabasePath: string
  readonly rewriteProvider: string
  readonly rewriteModel: string
  readonly rewriteTimeoutSeconds: number
  readonly ruleBuildTimeoutSeconds: number
}

export const Config: z<Config> = z.object({
  queryDatabasePath: z.string().required(),
  rewriteProvider: z.string().required(),
  rewriteModel: z.string().required(),
  rewriteTimeoutSeconds: z.number().step(1).min(1).max(300).default(90),
  ruleBuildTimeoutSeconds: z.number().step(1).min(1).max(300).default(60),
})

/** Open the typed domain, recover interrupted work, and publish the Host service. */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const domain = await ctx.storageDomain.open(crawlerColumnDomain)
  ctx.effect(() => () => domain.close(), 'site-crawler.domain-close')
  const db = new DatabaseSync(config.queryDatabasePath)
  ctx.effect(() => () => db.close(), 'site-crawler.collection-close')
  const repository = new SiteCrawlerRepository({ ...openCollectionTables(db), ...openMetadataTables(db) })
  await repository.recoverInterrupted()
  const generate = (purpose: 'site-crawler-rewrite' | 'site-crawler-rule') => (prompt: string, signal: AbortSignal) =>
    generateRewrite(ctx.llm.stream({
      provider: config.rewriteProvider,
      model: config.rewriteModel,
      purpose,
      ...(purpose === 'site-crawler-rule' ? { reasoningEffort: ReasoningEffortId('off') } : {}),
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      signal: AbortSignal.any([signal, AbortSignal.timeout(config.rewriteTimeoutSeconds * 1000)]),
    }))
  const service = new SiteCrawlerService(repository, ctx.crawlerEngine, ctx.subprocess, ctx.sandbox,
    generate('site-crawler-rewrite'), generate('site-crawler-rule'), config.ruleBuildTimeoutSeconds, () => {
      const ftp = ctx.get('siteCrawlerFtp')
      if (!ftp) throw new Error('FTP 凭据服务尚未就绪')
      return ftp
    })
  ctx.effect(() => () => service.close(), 'site-crawler.active-runs')
  service.queryLocalData = async (sql) => {
    if (sql.length > 20000 || !/^\s*(select|with|explain)\b/i.test(sql) || /;\s*\S/.test(sql.trim().replace(/;$/, ''))) throw new Error('请输入单条 SELECT 查询')
    const db = new DatabaseSync(config.queryDatabasePath, { readOnly: true })
    try {
      db.exec('PRAGMA query_only = ON')
      const statement = db.prepare(sql)
      const columns = statement.columns().map(column => column.name)
      const rows: (string | number | null)[][] = []
      for (const row of statement.iterate()) {
        if (rows.length === 500) return { columns, rows, truncated: true }
        rows.push(columns.map((column) => {
          const value = row[column]
          return value === null ? null : typeof value === 'number' ? value : String(value)
        }))
      }
      return { columns, rows, truncated: false }
    } finally { db.close() }
  }
  ctx.inject(['credentials'], (scope) => {
    const lifetime = new AbortController()
    scope.effect(() => () => lifetime.abort(), 'site-crawler.ftp-close')
    scope.provide('siteCrawlerFtp', new FtpConnections(scope.credentials, () => repository.getSystemSettings().requestTimeoutSeconds * 1000, lifetime.signal))
  })
  service.resumeImages()
  ctx.provide('siteCrawler', service)
}
