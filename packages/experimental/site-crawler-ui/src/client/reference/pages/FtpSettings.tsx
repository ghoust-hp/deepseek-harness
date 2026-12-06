/** FTP server cards, connection editor, and remote directory browser. */
import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowUp, ChevronRight, File, Folder, FolderOpen, Link as LinkIcon, Loader2, Pencil, Plus, RefreshCw, Server, Trash2, Zap } from 'lucide-react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { ftpConnectionSchema, ftpIdSchema, type FtpConnection, type FtpEntry, type FtpSummary } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SiteCrawlerRemoteClient } from '../../remote.ts'
import { formatFileSize } from '../../format-file-size.ts'
import { Badge, Button, Card, ConnectionFeedback, Empty, Field, FilterBar, FilterField, Input, Modal, Pagination, Select, Td, Th, cx, useDestructiveAction } from '../ui.tsx'
import { QueryActions } from '../QueryActions.tsx'
import css from './FtpSettings.module.css'

type Props = PropsLocale<'siteCrawler'> & { crawler: SiteCrawlerRemoteClient }
type Dialog = { kind: 'edit'; profile: FtpSummary | null } | { kind: 'browse'; profile: FtpSummary }

async function valueOf<T>(operation: Promise<RemoteResult<T>>): Promise<T> {
  const result = await operation
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

function errorText(error: unknown) { return error instanceof Error ? error.message : String(error) }

/**
 * @param props.crawler - authenticated site crawler client.
 * @param props.t - labels for the settings panel.
 * @returns the saved FTP connections and their actions.
 */
export function FtpSettings({ crawler, t }: Props) {
  const [profiles, setProfiles] = useState<FtpSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [reload, setReload] = useState(0)
  const [confirm, confirmation] = useDestructiveAction()
  const filterId = useId()
  const [keyword, setKeyword] = useState('')
  const [protocol, setProtocol] = useState('')
  const [query, setQuery] = useState({ keyword: '', protocol: '' })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const filtered = profiles.filter(profile =>
    (!query.protocol || query.protocol === (profile.secure ? 'ftps' : 'ftp')) &&
    [profile.name, profile.host, profile.username, profile.root].some(value => value.toLowerCase().includes(query.keyword)),
  )
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const reset = () => {
    setKeyword('')
    setProtocol('')
    setQuery({ keyword: '', protocol: '' })
    setPage(1)
  }
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void valueOf(crawler.listFtpConnections()).then(rows => { if (active) setProfiles(rows) })
      .catch(error => { if (active) setError(errorText(error)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [crawler, reload])

  return <section className="crawler-prompt-page">
    <FilterBar t={t} onQuery={() => { setQuery({ keyword: keyword.trim().toLowerCase(), protocol }); setPage(1) }} onReset={reset}
      actions={<Button variant="primary" disabled={loading} onClick={() => setDialog({ kind: 'edit', profile: null })}><Plus size={16} />{t('ftpAdd')}</Button>}>
      <FilterField className={cx(css.searchField)} label={t('keyword')} htmlFor={filterId + '-keyword'}>
        <Input id={filterId + '-keyword'} value={keyword} onChange={setKeyword} placeholder={t('ftpQueryPlaceholder')} />
      </FilterField>
      <FilterField label={t('ftpProtocol')} htmlFor={filterId + '-protocol'} className="w-36">
        <Select id={filterId + '-protocol'} value={protocol} onChange={setProtocol} placeholder={t('taskDetailsAll')}
          options={[{ value: 'ftp', label: 'FTP' }, { value: 'ftps', label: 'FTPS' }]} />
      </FilterField>
    </FilterBar>
    <div className="crawler-prompt-scroll">
      {error ? <div className={css.listError}><ConnectionFeedback success={false} message={error} /><Button variant="outline" onClick={() => setReload(n => n + 1)}><RefreshCw size={14} />{t('refresh')}</Button></div>
        : loading ? <Loading label={t('ftpLoading')} />
        : !visible.length ? <Card><Empty text={t(profiles.length ? 'ftpNoMatches' : 'ftpEmpty')} /></Card>
        : <div className={css.cardGrid}>
          {visible.map(profile => <ConnectionCard key={profile.id} profile={profile} crawler={crawler} t={t}
            browse={() => setDialog({ kind: 'browse', profile })} edit={() => setDialog({ kind: 'edit', profile })}
            remove={() => confirm({ title: t('ftpDelete'), children: profile.name, onConfirm: async () => {
              await valueOf(crawler.deleteFtpConnection(profile.id))
              setProfiles(rows => rows.filter(row => row.id !== profile.id))
            } })} />)}
        </div>}
    </div>
    <Card className="px-4 py-3"><Pagination page={currentPage} pageSize={pageSize} total={filtered.length}
      onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1) }} /></Card>
    {confirmation}
    {dialog?.kind === 'edit' && <Editor profile={dialog.profile} crawler={crawler} t={t} close={() => setDialog(null)} saved={row => {
      setProfiles(rows => [...rows.filter(item => item.id !== row.id), row].sort((a, b) => a.name.localeCompare(b.name)))
      if (!dialog.profile) reset()
      setDialog(null)
    }} />}
    {dialog?.kind === 'browse' && <FtpBrowser profile={dialog.profile} crawler={crawler} t={t} close={() => setDialog(null)} />}
  </section>
}

function Loading({ label }: { label: string }) {
  return <div role="status" aria-label={label} className={css.loading}><Loader2 size={20} className="animate-spin" aria-hidden="true" /></div>
}

function ServerIdentity({ profile }: { profile: FtpSummary }) {
  const host = profile.host.includes(':') ? '[' + profile.host + ']' : profile.host
  return <div className={css.identity}>
    <span className={css.serverIcon}><Server size={18} aria-hidden="true" /></span>
    <div className={css.identityText}>
      <div className={css.titleLine}><strong>{profile.name}</strong><Badge tone={profile.secure ? 'blue' : 'gray'}>{profile.secure ? 'FTPS' : 'FTP'}</Badge></div>
      <code>{host}:{profile.port}</code>
    </div>
  </div>
}

function ConnectionCard({ profile, crawler, t, browse, edit, remove }: Props & { profile: FtpSummary; browse: () => void; edit: () => void; remove: () => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ profile: FtpSummary; success: boolean; message: string } | null>(null)
  const test = async () => {
    setBusy(true)
    setResult(null)
    try {
      const { hasPassword: _hasPassword, ...draft } = profile
      await valueOf(crawler.testFtpConnection(draft))
      setResult({ profile, success: true, message: t('ftpConnected') })
    } catch (failure) { setResult({ profile, success: false, message: errorText(failure) }) }
    finally { setBusy(false) }
  }
  return <Card className={cx(css.connectionCard)}>
    <div className={css.cardHeader}>
      <ServerIdentity profile={profile} />
      <div className="crawler-resource-actions">
        <Tooltip label={t('ftpEdit')} portal side="top" delayMs={250}>
          <button type="button" aria-label={t('ftpEdit')} onClick={edit}><Pencil /></button>
        </Tooltip>
        <Tooltip label={t('ftpDelete')} portal side="top" delayMs={250}>
          <button type="button" aria-label={t('ftpDelete')} className="crawler-resource-delete" onClick={remove}><Trash2 /></button>
        </Tooltip>
      </div>
    </div>
    <dl className={css.values}>
      <div><dt>{t('ftpUser')}</dt><dd>{profile.username}</dd></div>
      <div><dt>{t('ftpRoot')}</dt><dd><code>{profile.root}</code></dd></div>
    </dl>
    {result?.profile === profile && <ConnectionFeedback success={result.success} message={result.message} />}
    <div className={css.cardActions}>
      <Button variant="primary" onClick={browse}><FolderOpen size={15} />{t('ftpBrowse')}</Button>
      <Button variant="outline" disabled={busy} onClick={() => void test()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}{t(busy ? 'ftpTesting' : 'ftpTest')}</Button>
    </div>
  </Card>
}

function Editor({ profile, crawler, t, close, saved }: Props & { profile: FtpSummary | null; close: () => void; saved: (row: FtpSummary) => void }) {
  const [draft, setDraft] = useState<FtpConnection>(() => ({
    id: profile?.id ?? ftpIdSchema.parse(crypto.randomUUID()), name: profile?.name ?? '', host: profile?.host ?? '',
    port: profile?.port ?? 21, secure: profile?.secure ?? false, username: profile?.username ?? '', root: profile?.root ?? '/',
  }))
  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const change = (patch: Partial<FtpConnection>) => { setDraft({ ...draft, ...patch }); setMessage(''); setError('') }
  const { password, ...connection } = draft
  const valid = ftpConnectionSchema.safeParse(password ? draft : connection)
  const submit = async (action: 'test' | 'save') => {
    if (busy || !valid.success) return
    setBusy(action); setMessage(''); setError('')
    try {
      if (action === 'save') saved(await valueOf(crawler.saveFtpConnection(valid.data)))
      else { await valueOf(crawler.testFtpConnection(valid.data)); setMessage(t('ftpConnected')) }
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(null) }
  }
  return <Modal open title={t(profile ? 'ftpEdit' : 'ftpAdd')} closeLabel={t('taskDetailsClose')} onClose={() => { if (!busy) close() }}
    width={640} footer={<div className={css.actions}>
      <Button variant="outline" disabled={!!busy || !valid.success} onClick={() => void submit('test')}>{busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}{t(busy === 'test' ? 'ftpTesting' : 'ftpTest')}</Button>
      <Button variant="outline" disabled={!!busy} onClick={close}>{t('cancel')}</Button>
      <Button variant="primary" disabled={!!busy || !valid.success} onClick={() => void submit('save')}>{t('save')}</Button>
    </div>}>
    <div className={css.editorBody}>
    <fieldset disabled={!!busy} className={css.form}>
      <Field label={t('name')} required><Input value={draft.name} onChange={name => change({ name })} /></Field>
      <Field label={t('ftpProtocol')}><Select disabled={!!busy} value={draft.secure ? 'ftps' : 'ftp'} options={[{ value: 'ftp', label: 'FTP' }, { value: 'ftps', label: t('ftpExplicitTls') }]} onChange={v => change({ secure: v === 'ftps' })} /></Field>
      <Field label={t('ftpHost')} required><Input placeholder="ftp.example.com" value={draft.host} onChange={host => change({ host })} /></Field>
      <Field label={t('ftpPort')} required><Input type="number" value={draft.port || ''} onChange={v => change({ port: Number(v) })} /></Field>
      <Field label={t('ftpUser')} required><Input value={draft.username} onChange={username => change({ username })} /></Field>
      <Field label={t('ftpPassword')}><Input type="password" placeholder={profile?.hasPassword ? t('ftpKeepPassword') : ''} value={draft.password ?? ''} onChange={password => change({ password })} /></Field>
      <Field label={t('ftpRoot')} required><Input value={draft.root} onChange={root => change({ root })} /></Field>
    </fieldset>
    {(error || message) && <ConnectionFeedback success={!error} message={error || message} />}
    </div>
  </Modal>
}

/** Browse a saved FTP profile and optionally confirm the currently loaded directory. */
export function FtpBrowser({ profile, crawler, t, close, select, initialPath = [] }: Props & {
  profile: FtpSummary; close: () => void; select?: (path: string[]) => void; initialPath?: readonly string[]
}) {
  const [path, setPath] = useState<string[]>(() => [...initialPath])
  const [listing, setListing] = useState<{ path: string[]; entries: FtpEntry[] } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [reload, setReload] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const rows = listing?.path === path ? listing.entries : null
  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    void valueOf(crawler.browseFtpDirectory(profile.id, path))
      .then(entries => { if (active) setListing({ path, entries }) })
      .catch(failure => { if (active) setError(errorText(failure)) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [crawler, profile.id, path, reload])
  const segments = [profile.root, ...path]
  return <Modal open title={t(select ? 'apkChooseDirectory' : 'ftpBrowse')} closeLabel={t('taskDetailsClose')} onClose={close} width={820}
    footer={select && <Button variant="primary" disabled={busy || !!error || rows === null} onClick={() => select(path)}>{t('apkUseDirectory')}</Button>}>
    <div className={css.browser}>
      <ServerIdentity profile={profile} />
      <div className={css.browserToolbar}>
        <nav className={css.path} aria-label={t('ftpLocation')}>
          <FolderOpen size={15} aria-hidden="true" />
          <ol>{segments.map((name, index) => <li key={index}>
            {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
            {index === path.length ? <span aria-current="location">{name}</span>
              : <button type="button" onClick={() => setPath(path.slice(0, index))}>{name}</button>}
          </li>)}</ol>
        </nav>
        <div className={css.navActions}>
          <Button variant="outline" disabled={!path.length} onClick={() => setPath(path.slice(0, -1))}><ArrowUp size={14} />{t('ftpParent')}</Button>
          <Button variant="outline" disabled={busy} onClick={() => setReload(n => n + 1)}><RefreshCw size={14} className={busy ? 'animate-spin' : ''} />{t('refresh')}</Button>
        </div>
      </div>
      {error && <ConnectionFeedback success={false} message={error} />}
      {rows !== null
        ? <DirectoryListing entries={rows} pageSize={pageSize} onPageSizeChange={setPageSize} t={t} openFolder={name => setPath([...path, name])} />
        : !error && <Loading label={t('ftpLoading')} />}
    </div>
  </Modal>
}

function DirectoryListing({ entries, pageSize, onPageSizeChange, t, openFolder }: PropsLocale<'siteCrawler'> & {
  entries: FtpEntry[]
  pageSize: number
  onPageSizeChange: (size: number) => void
  openFolder: (name: string) => void
}) {
  const id = useId()
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const matches = useMemo(() => query ? entries.filter(entry => entry.name.toLowerCase().includes(query)) : entries, [entries, query])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matches.length / pageSize)))
  const offset = (currentPage - 1) * pageSize
  const visible = matches.slice(offset, offset + pageSize)
  const reset = () => { setKeyword(''); setQuery(''); setPage(1) }
  return <Card className={cx(css.directory)}>
    <form className={css.fileSearch} aria-label={t('ftpSearchDirectory')} onSubmit={event => {
      event.preventDefault()
      setQuery(keyword.trim().toLowerCase())
      setPage(1)
    }}>
      <label htmlFor={id} className={css.fileQuery}>
        <span>{t('ftpSearchDirectory')}</span>
        <Input id={id} value={keyword} onChange={setKeyword} placeholder={t('ftpSearchNames')} />
      </label>
      <QueryActions t={t} onReset={reset} />
    </form>
    <div key={JSON.stringify([currentPage, pageSize, query])} className={css.entries}>
      <table aria-label={t('ftpBrowse')}>
        <thead><tr><Th>{t('name')}</Th><Th>{t('ftpKind')}</Th><Th>{t('articleSize')}</Th><Th>{t('ftpModified')}</Th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.name}>
          <Td>{row.kind === 'directory'
            ? <button type="button" className={css.folder} onClick={() => openFolder(row.name)}><Folder size={16} />{row.name}</button>
            : <span className={css.filename}>{row.kind === 'link' ? <LinkIcon size={16} /> : <File size={16} />}{row.name}</span>}</Td>
          <Td>{t(row.kind === 'directory' ? 'ftpDir' : row.kind === 'file' ? 'ftpFile' : 'ftpLink')}</Td>
          <Td>{row.kind === 'file' ? formatFileSize(row.size) : '—'}</Td>
          <Td>{row.modifiedAt?.includes('T') && !Number.isNaN(Date.parse(row.modifiedAt)) ? new Date(row.modifiedAt).toLocaleString() : row.modifiedAt ?? '—'}</Td>
        </tr>)}</tbody>
      </table>
    </div>
    {!matches.length && <Empty text={t(entries.length ? 'ftpNoMatchingEntries' : 'ftpEmptyDir')} />}
    <div className={css.fileFooter}>
      <span role="status">{t('ftpItems', { count: matches.length })}</span>
      {matches.length > 10 && <Pagination page={currentPage} pageSize={pageSize} total={matches.length} showTotal={false}
        onPageChange={setPage} onPageSizeChange={size => { onPageSizeChange(size); setPage(1) }} />}
    </div>
  </Card>
}
