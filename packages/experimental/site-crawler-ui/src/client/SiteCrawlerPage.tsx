import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  RuleId, RuleRevisionId, SiteId, TaskId, crawlRuleSchema,
  type RuleRecord, type RuleRevisionRecord, type SiteRecord, type TaskRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SiteCrawlerRemoteClient, SiteCrawlerSnapshot } from './remote.ts'
import { formatFileSize } from './format-file-size.ts'
import css from './SiteCrawlerPage.module.css'

type Tab = 'overview' | 'sites' | 'rules' | 'tasks' | 'articles' | 'resources'
type FormKind = 'site' | 'rule' | 'task' | null

export interface SiteCrawlerPageProps extends PropsLocale<'siteCrawler'> {
  readonly crawler: SiteCrawlerRemoteClient
}

const EMPTY: SiteCrawlerSnapshot = {
  sites: [], rules: [], ruleRevisions: [], tasks: [], resources: [], articles: [],
  syncTargets: [], fieldMappings: [], syncRuns: [], taskRuns: [], syncTasks: [],
}
const DEFAULT_RULE = JSON.stringify({
  version: 1,
  mode: 'auto',
  list: {
    urlTemplate: 'https://example.com/page/{page}', itemSelector: '.item',
    link: { selector: 'a', attribute: 'href', multiple: false, required: true },
    title: { selector: '.title', multiple: false, required: false },
  },
  detail: {
    sampleUrl: 'https://example.com/item/sample',
    fields: { title: { selector: 'h1', multiple: false, required: true } },
    resources: [{ kind: 'apk', selector: '.download', attribute: 'href', required: false }],
  },
}, null, 2)

/** Main dashboard panel for crawler configuration and task lifecycle. */
export function SiteCrawlerPage({ crawler, t }: SiteCrawlerPageProps) {
  const [tab, setTab] = useState<Tab>('overview')
  const [form, setForm] = useState<FormKind>(null)
  const [snapshot, setSnapshot] = useState<SiteCrawlerSnapshot>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const result = await crawler.snapshot()
    if (result.ok) { setSnapshot(result.value); setError(null) }
    else setError(`${t('loadFailed')}: ${result.error.message}`)
    setLoading(false)
  }, [crawler, t])

  useEffect(() => { void load() }, [load])
  const active = snapshot.tasks.some(task => ['running', 'pausing', 'cancelling'].includes(task.status))
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => { void load() }, 2000)
    return () => { window.clearInterval(timer) }
  }, [active, load])

  const action = async (task: TaskRecord, operation: 'start' | 'pause' | 'cancel'): Promise<void> => {
    const result = operation === 'start' ? await crawler.startTask(task.id, task.revision)
      : operation === 'pause' ? await crawler.pauseTask(task.id, task.revision)
        : await crawler.cancelTask(task.id, task.revision)
    if (!result.ok) setError(result.error.message)
    await load()
  }

  const counts = useMemo(() => ({
    sites: snapshot.sites.length,
    tasks: snapshot.tasks.filter(task => ['queued', 'running', 'pausing', 'cancelling'].includes(task.status)).length,
    articles: snapshot.articles.length,
    resources: snapshot.resources.length,
  }), [snapshot])

  return <main className={css.page}>
    <header className={css.header}>
      <div><h1>{t('title')}</h1><p>{t('intro')}</p></div>
      <button className={css.secondaryButton} type="button" onClick={() => { void load() }} disabled={loading}>{loading ? t('refreshing') : t('refresh')}</button>
    </header>
    <nav className={css.tabs} aria-label={t('title')}>
      {(['overview', 'sites', 'rules', 'tasks', 'articles', 'resources'] as const).map(id =>
        <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); setForm(null) }}>{t(id)}</button>)}
    </nav>
    {error && <div className={css.error} role="alert">{error}</div>}
    <section className={css.content}>
      {tab === 'overview' && <div className={css.metrics}>
        <Metric value={counts.sites} label={t('configuredSites')} />
        <Metric value={counts.tasks} label={t('activeTasks')} />
        <Metric value={counts.articles} label={t('collectedArticles')} />
        <Metric value={counts.resources} label={t('downloadedResources')} />
      </div>}
      {tab === 'sites' && <>
        <SectionHead title={t('sites')} action={t('addSite')} onAction={() => { setForm('site') }} />
        {form === 'site' && <SiteForm crawler={crawler} t={t} done={async () => { setForm(null); await load() }} />}
        <CardList empty={t('emptySites')}>{snapshot.sites.map(site => <article className={css.card} key={site.id}>
          <div><h2>{site.name}</h2><a href={site.baseUrl} target="_blank" rel="noreferrer">{site.baseUrl}</a><p>{site.notes}</p></div>
          <span className={css.badge}>{site.enabled ? t('enabled') : t('disabled')}</span>
        </article>)}</CardList>
      </>}
      {tab === 'rules' && <>
        <SectionHead title={t('rules')} action={t('addRule')} onAction={() => { setForm('rule') }} />
        {form === 'rule' && <RuleForm crawler={crawler} sites={snapshot.sites} t={t} done={async () => { setForm(null); await load() }} />}
        <CardList empty={t('emptyRules')}>{snapshot.rules.map(rule => <article className={css.card} key={rule.id}>
          <div><h2>{rule.name}</h2><p>{snapshot.sites.find(site => site.id === rule.siteId)?.name ?? rule.siteId}</p></div>
          <span className={css.badge}>v{snapshot.ruleRevisions.find(revision => revision.id === rule.activeRevisionId)?.number ?? 0}</span>
        </article>)}</CardList>
      </>}
      {tab === 'tasks' && <>
        <SectionHead title={t('tasks')} action={t('addTask')} onAction={() => { setForm('task') }} />
        {form === 'task' && <TaskForm crawler={crawler} snapshot={snapshot} t={t} done={async () => { setForm(null); await load() }} />}
        <CardList empty={t('emptyTasks')}>{snapshot.tasks.map(task => <article className={css.card} key={task.id}>
          <div><h2>{task.name}</h2><p>{t('pages')}: {task.startPage}–{task.endPage} · {t('status')}: {task.status}</p></div>
          <div className={css.actions}>
            {['queued', 'paused', 'failed', 'interrupted'].includes(task.status) && <button type="button" onClick={() => { void action(task, 'start') }}>{t('start')}</button>}
            {task.status === 'running' && <button type="button" onClick={() => { void action(task, 'pause') }}>{t('pause')}</button>}
            {['queued', 'running', 'pausing', 'paused', 'cancelling', 'interrupted'].includes(task.status) && <button type="button" onClick={() => { void action(task, 'cancel') }}>{t('stop')}</button>}
          </div>
        </article>)}</CardList>
      </>}
      {tab === 'articles' && <CardList empty={t('emptyArticles')}>{snapshot.articles.map(article => <article className={css.card} key={article.id}><div><h2>{article.title}</h2><a href={article.sourceUrl} target="_blank" rel="noreferrer">{article.sourceUrl}</a></div></article>)}</CardList>}
      {tab === 'resources' && <CardList empty={t('emptyResources')}>{snapshot.resources.map(resource => <article className={css.card} key={resource.id}><div><h2>{resource.relativePath}</h2><p>{resource.kind} · {formatFileSize(resource.sizeBytes)} · {resource.sha256.slice(0, 12)}</p></div></article>)}</CardList>}
    </section>
  </main>
}

function Metric({ value, label }: { readonly value: number; readonly label: string }) { return <article className={css.metric}><strong>{value}</strong><span>{label}</span></article> }
function SectionHead({ title, action, onAction }: { readonly title: string; readonly action: string; readonly onAction: () => void }) { return <div className={css.sectionHead}><h2>{title}</h2><button type="button" onClick={onAction}>{action}</button></div> }
function CardList({ empty, children }: { readonly empty: string; readonly children: ReactNode }) { return <div className={css.list}>{Array.isArray(children) && children.length === 0 ? <p className={css.empty}>{empty}</p> : children}</div> }

type T = SiteCrawlerPageProps['t']
function FormShell({ children, t, submit }: { readonly children: ReactNode; readonly t: T; readonly submit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <form className={css.form} onSubmit={submit}>{children}<div className={css.formActions}><button type="submit">{t('save')}</button></div></form>
}

function SiteForm({ crawler, t, done }: { readonly crawler: SiteCrawlerRemoteClient; readonly t: T; readonly done: () => Promise<void> }) {
  const [message, setMessage] = useState<string | null>(null)
  return <FormShell t={t} submit={async (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); const raw = String(data.get('baseUrl') ?? '')
    let url: URL; try { url = new URL(raw) } catch { setMessage(t('invalidUrl')); return }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') { setMessage(t('invalidUrl')); return }
    const allowedHosts = String(data.get('allowedHosts') ?? '').split(/[\s,]+/).map(host => host.trim().toLowerCase()).filter(Boolean)
    if (allowedHosts.some((host) => { try { return new URL(`https://${host}`).hostname !== host } catch { return true } })) { setMessage(t('invalidHosts')); return }
    const now = new Date().toISOString(); const site: SiteRecord = { id: SiteId(crypto.randomUUID()), revision: 0, name: String(data.get('name') ?? ''), baseUrl: url.href, allowedHosts, notes: String(data.get('notes') ?? ''), enabled: true, createdAt: now, updatedAt: now }
    const result = await crawler.saveSite(site, null); if (!result.ok) { setMessage(result.error.message); return } await done()
  }}><label>{t('name')}<input name="name" required /></label><label>{t('baseUrl')}<input name="baseUrl" type="url" required /></label><label className={css.wide}>{t('allowedHosts')}<input name="allowedHosts" placeholder={t('allowedHostsHint')} /></label><label>{t('notes')}<textarea name="notes" /></label>{message && <p className={css.formError}>{message}</p>}</FormShell>
}

function RuleForm({ crawler, sites, t, done }: { readonly crawler: SiteCrawlerRemoteClient; readonly sites: readonly SiteRecord[]; readonly t: T; readonly done: () => Promise<void> }) {
  const [message, setMessage] = useState<string | null>(null)
  return <FormShell t={t} submit={async (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); let parsed: unknown
    try { parsed = JSON.parse(String(data.get('json') ?? '')) } catch (cause) { setMessage(cause instanceof Error ? cause.message : String(cause)); return }
    const checked = crawlRuleSchema.safeParse(parsed); if (!checked.success) { setMessage(checked.error.message); return }
    const now = new Date().toISOString(), ruleId = RuleId(crypto.randomUUID()), revisionId = RuleRevisionId(crypto.randomUUID())
    const rule: RuleRecord = { id: ruleId, siteId: SiteId(String(data.get('siteId'))), revision: 0, name: String(data.get('name') ?? ''), activeRevisionId: null, createdAt: now, updatedAt: now }
    const revision: RuleRevisionRecord = { id: revisionId, ruleId, number: 1, rule: checked.data, testedAt: null, createdAt: now }
    const first = await crawler.saveRule(rule, null); if (!first.ok) { setMessage(first.error.message); return }
    const second = await crawler.saveRuleRevision(revision); if (!second.ok) { setMessage(second.error.message); return }
    const activated = await crawler.saveRule({ ...rule, revision: 1, activeRevisionId: revisionId, updatedAt: new Date().toISOString() }, 0)
    if (!activated.ok) { setMessage(activated.error.message); return } await done()
  }}><label>{t('name')}<input name="name" required /></label><label>{t('site')}<select name="siteId" required>{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label><label className={css.wide}>{t('ruleJson')}<textarea name="json" rows={14} defaultValue={DEFAULT_RULE} required /></label>{message && <p className={css.formError}>{message}</p>}</FormShell>
}

function TaskForm({ crawler, snapshot, t, done }: { readonly crawler: SiteCrawlerRemoteClient; readonly snapshot: SiteCrawlerSnapshot; readonly t: T; readonly done: () => Promise<void> }) {
  const activeRules = snapshot.rules.flatMap((rule) => { const revision = snapshot.ruleRevisions.find(item => item.id === rule.activeRevisionId); return revision ? [{ rule, revision }] : [] })
  const [message, setMessage] = useState<string | null>(null)
  return <FormShell t={t} submit={async (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); const revision = activeRules.find(item => item.revision.id === data.get('revisionId'))
    if (!revision) { setMessage(t('emptyRules')); return }
    const now = new Date().toISOString(); const task: TaskRecord = { id: TaskId(crypto.randomUUID()), siteId: revision.rule.siteId, listRuleId: revision.rule.id, detailRuleId: revision.rule.id, revision: 0, name: String(data.get('name') ?? ''), startPage: Number(data.get('startPage')), endPage: Number(data.get('endPage')), storageRoot: '', status: 'queued', collected: 0, total: 0, skipped: 0, createdAt: now, updatedAt: now }
    const result = await crawler.saveTask(task, null); if (!result.ok) { setMessage(result.error.message); return } await done()
  }}><label>{t('name')}<input name="name" required /></label><label>{t('rule')}<select name="revisionId" required>{activeRules.map(({ rule, revision }) => <option key={revision.id} value={revision.id}>{rule.name} · v{revision.number}</option>)}</select></label><label>{t('startPage')}<input name="startPage" type="number" min="1" defaultValue="1" required /></label><label>{t('endPage')}<input name="endPage" type="number" min="1" defaultValue="1" required /></label>{message && <p className={css.formError}>{message}</p>}</FormShell>
}
