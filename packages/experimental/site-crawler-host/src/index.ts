/** SQLite-routed Host plugin for site-crawler state. */
import type { Context } from '@deepseek-ai/cordis'
import { siteCrawlerDomainSpec } from './domain.ts'
import { repositoryTables, SiteCrawlerRepository } from './repository.ts'
import { SiteCrawlerService } from './service.ts'

export { siteCrawlerDomainSpec } from './domain.ts'
export { RepositoryError } from './errors.ts'
export { repositoryTables, SiteCrawlerRepository, type RepositoryTables } from './repository.ts'
export { SiteCrawlerService } from './service.ts'

export const name = 'site-crawler-host'
export const inject = ['storageDomain', 'crawlerEngine', 'subprocess', 'sandbox']

/** Open the typed domain, recover interrupted work, and publish the Host service. */
export async function apply(ctx: Context): Promise<void> {
  const domain = await ctx.storageDomain.open(siteCrawlerDomainSpec)
  ctx.effect(() => () => domain.close(), 'site-crawler.domain-close')
  const repository = new SiteCrawlerRepository(repositoryTables(domain))
  await repository.recoverInterrupted()
  const service = new SiteCrawlerService(repository, ctx.crawlerEngine, ctx.subprocess, ctx.sandbox)
  ctx.effect(() => () => service.close(), 'site-crawler.active-runs')
  ctx.provide('siteCrawler', service)
}
