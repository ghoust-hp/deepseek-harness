/** Task summary and submitted filters for paged collection results. */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaskArticleQuery } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { Loader2 } from 'lucide-react'
import type { SiteCrawlerLocaleKey } from '../locales.ts'
import { ArticleText } from './ArticleText.tsx'
import { QueryActions } from './QueryActions.tsx'
import { TaskArticleTable } from './TaskArticleTable.tsx'
import css from './TaskDetails.module.css'
import { useStore, type Article, type Resource, type Task } from './store.tsx'
import { Empty, Pagination, Select } from './ui.tsx'

const allArticles: TaskArticleQuery = { keyword: '', contentStatus: 'all', imageStatus: 'all' }
const contentLabels = {
  all: 'taskDetailsAll', collected: 'taskDetailsCollected', filtered: 'articleFiltered', failed: 'articleCollectionFailed',
} satisfies Record<TaskArticleQuery['contentStatus'], SiteCrawlerLocaleKey>
const imageLabels = {
  all: 'taskDetailsAll', failed: 'taskDetailsImagesFailed', pending: 'taskDetailsImagesPending',
  done: 'taskDetailsImagesDone', none: 'taskDetailsImagesNone',
} satisfies Record<TaskArticleQuery['imageStatus'], SiteCrawlerLocaleKey>
type SubmittedSearch = { query: TaskArticleQuery; page: number; pageSize: number }

/**
 * @param props.task - the displayed task and current revision used to refresh results.
 * @param props.status - status display shared with the task list.
 * @param props.siteName - name of the task's site.
 * @param props.listRuleName - name of the task's list extraction rule.
 * @param props.detailRuleName - name of the task's detail extraction rule.
 * @param props.t - collection detail labels.
 * @returns a detail view whose query and pagination are scoped to one open task.
 */
export function TaskDetails({ task, status, siteName, listRuleName, detailRuleName, t }: PropsLocale<'siteCrawler'> & {
  task: Task
  status: ReactNode
  siteName: string
  listRuleName: string
  detailRuleName: string
}) {
  const { loadTaskArticlesPage } = useStore()
  const id = useId()
  const [draft, setDraft] = useState(allArticles)
  const [request, setRequest] = useState<SubmittedSearch>({ query: allArticles, page: 1, pageSize: 10 })
  const [results, setResults] = useState<{ items: Article[]; resources: Resource[]; total: number; request: SubmittedSearch } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    void loadTaskArticlesPage(task.id, request.page, request.pageSize, request.query).then(result => {
      if (!active) return
      if (result.ok) setResults({ items: result.items, resources: result.resources, total: result.total, request })
      else setError(result.message)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : String(failure))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [loadTaskArticlesPage, task.id, task.revision, request])

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRequest(current => ({ ...current, query: { ...draft, keyword: draft.keyword.trim() }, page: 1 }))
  }
  const reset = () => {
    setDraft(allArticles)
    setRequest(current => ({ ...current, query: allArticles, page: 1 }))
  }

  return <div className={css.details}>
    <section className={css.summary} aria-labelledby={`${id}-task`}>
      <div className={css.summaryTop}>
        <div className={css.taskIdentity}>
          <h3 id={`${id}-task`}>{task.name}</h3>
          <p>{t('taskDetailsCreated', { time: task.createdAt })}</p>
        </div>
        {status}
      </div>
      <dl className={css.metadata}>
        <div><dt>{t('taskDetailsSite')}</dt><dd><ArticleText value={siteName} t={t} /></dd></div>
        <div><dt>{t('taskDetailsListRule')}</dt><dd><ArticleText value={listRuleName} t={t} /></dd></div>
        <div><dt>{t('taskDetailsDetailRule')}</dt><dd><ArticleText value={detailRuleName} t={t} /></dd></div>
      </dl>
    </section>

    <section className={css.results} aria-labelledby={`${id}-results`}>
      <header className={css.resultsHeader}>
        <h3 id={`${id}-results`}>{t('taskDetailsResults')}</h3>
        <span role="status">{loading ? t('queryRunning') : results && t('taskDetailsResultsCount', { count: results.total })}</span>
      </header>
      <form className={css.filters} aria-label={t('query')} onSubmit={search}>
        <label className={css.keyword} htmlFor={`${id}-keyword`}>
          <span>{t('keyword')}</span>
          <Input id={`${id}-keyword`} className={css.keywordInput!} value={draft.keyword} maxLength={500}
            onChange={event => setDraft({ ...draft, keyword: event.currentTarget.value })} placeholder={t('taskDetailsKeywordPlaceholder')} />
        </label>
        <label className={css.filter} htmlFor={`${id}-content`}>
          <span>{t('taskDetailsContentStatus')}</span>
          <Select id={`${id}-content`} value={draft.contentStatus}
            onChange={value => setDraft({ ...draft, contentStatus: value as TaskArticleQuery['contentStatus'] })}
            options={Object.entries(contentLabels).map(([value, label]) => ({ value, label: t(label) }))} />
        </label>
        <label className={css.filter} htmlFor={`${id}-images`}>
          <span>{t('taskDetailsImageStatus')}</span>
          <Select id={`${id}-images`} value={draft.imageStatus}
            onChange={value => setDraft({ ...draft, imageStatus: value as TaskArticleQuery['imageStatus'] })}
            options={Object.entries(imageLabels).map(([value, label]) => ({ value, label: t(label) }))} />
        </label>
        <div className={css.actions}>
          <QueryActions t={t} onReset={reset} />
        </div>
      </form>
      {error !== null && <p role="alert" className={css.error}>{t('taskDetailsSearchFailed')}{error && <span>{error}</span>}</p>}
      <div aria-busy={loading}>
        <TaskArticleTable showYyb={!!task.matchYyb} articles={results?.items ?? []} resources={results?.resources ?? []} t={t} />
        {loading && !results && <div className={css.loading}><Loader2 size={20} aria-hidden="true" className="animate-spin" /></div>}
        {!loading && error === null && results?.total === 0 && <Empty text={t('taskDetailsEmpty')} />}
      </div>
      {results && results.total > 0 && <div className={css.pagination}>
        <Pagination page={results.request.page} pageSize={results.request.pageSize} total={results.total} showTotal={false}
          onPageChange={page => { if (!loading) setRequest({ ...results.request, page }) }}
          onPageSizeChange={pageSize => { if (!loading) setRequest({ ...results.request, page: 1, pageSize }) }} />
      </div>}
    </section>
  </div>
}
