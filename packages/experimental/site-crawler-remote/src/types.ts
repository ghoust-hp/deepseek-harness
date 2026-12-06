import type { Context } from '@deepseek-ai/cordis'
import type { RuleRecord, RuleRevisionRecord, SiteRecord, TaskRecord, TaskRunRecord, SyncTargetSummary, FieldMappingRecord, SyncRunRecord, SyncTaskRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract/types'

/** Complete dashboard snapshot read consistently within one Host turn. */
export interface SiteCrawlerSnapshot {
  readonly sites: readonly SiteRecord[]
  readonly rules: readonly RuleRecord[]
  readonly ruleRevisions: readonly RuleRevisionRecord[]
  readonly tasks: readonly TaskRecord[]
  readonly resources: ReturnType<Context['siteCrawler']['listResources']>
  readonly taskStats?: Readonly<Record<string, ReturnType<Context['siteCrawler']['taskArticleStats']>>>
  readonly articles: ReturnType<Context['siteCrawler']['listArticles']>
  readonly syncTargets: readonly SyncTargetSummary[]
  readonly fieldMappings: readonly FieldMappingRecord[]
  readonly syncRuns: readonly SyncRunRecord[]
  readonly taskRuns: readonly TaskRunRecord[]
  readonly syncTasks: readonly SyncTaskRecord[]
}
