// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useId, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { crawlerSystemSettingsSchema } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { CircleHelp, Plus, Trash2, CheckCircle2, XCircle, Loader2, Zap, Upload } from 'lucide-react'
import { DestructiveDialog, useDestructiveAction, Card, CardHead, Badge, Button, Field, FilterBar, FilterField, Input, Pagination, Textarea, Select, Toggle, Segmented, Modal, Th, Td, Empty, cx } from '../ui.tsx'
import { useStore, uid, now, type Proxy } from '../store.tsx'

import { SiteListLayout } from '../SiteListLayout.tsx'

export default function Settings({ tab, t }: PropsLocale<'siteCrawler'> & { tab: number }) {
  const { promptSettings, promptError } = useStore()
  if (tab === 1) return promptSettings ? <Prompts t={t} /> : <Empty text={promptError ? `提示词读取失败：${promptError}` : '正在读取提示词…'} />
  if (tab === 3) return <Proxies />
  return <div className="space-y-4"><CollectedData /><SystemParameters t={t} /></div>
}

function ParameterHelp({ label, children }: { label: string; children: string }) {
  const id = useId()
  return <span className="crawler-parameter-help">
    <button type="button" aria-label={label + '说明'} aria-describedby={id}><CircleHelp size={16} /></button>
    <span id={id} role="tooltip">{children}</span>
  </span>
}

function SystemParameters({ t }: PropsLocale<'siteCrawler'>) {
  const { getSystemSettings, saveSystemSettings, toastMsg } = useStore()
  const [interval, setInterval] = useState('')
  const [timeout, setTimeout] = useState('')
  const [softwareTimeout, setSoftwareTimeout] = useState('')
  const [detail, setDetail] = useState('0')
  const [images, setImages] = useState('0')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const checked = crawlerSystemSettingsSchema.safeParse({ requestIntervalSeconds: Number(interval), requestTimeoutSeconds: Number(timeout), softwareDownloadTimeoutSeconds: softwareTimeout.trim() ? Number(softwareTimeout) : NaN, detailConcurrency: Number(detail), imageConcurrency: Number(images) })

  useEffect(() => {
    let active = true
    void getSystemSettings().then((result) => {
      if (!active) return
      if (result.ok) {
        setInterval(String(result.value.requestIntervalSeconds))
        setTimeout(String(result.value.requestTimeoutSeconds))
        setSoftwareTimeout(String(result.value.softwareDownloadTimeoutSeconds))
        setDetail(String(result.value.detailConcurrency))
        setImages(String(result.value.imageConcurrency))
      } else setError(result.error.message)
    }).catch((failure) => {
      if (active) setError(String(failure))
    }).finally(() => {
      if (active) setBusy(false)
    })
    return () => { active = false }
  }, [])

  const save = async () => {
    if (busy || !checked.success) return
    setBusy(true)
    setError('')
    try {
      const result = await saveSystemSettings(checked.data)
      if (!result.ok) setError(result.error.message)
      else toastMsg('系统配置已保存')
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  return <Card>
    <CardHead title="参数配置" />
    <form className="crawler-settings-form" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="crawler-settings-row">
        <div className="crawler-settings-label">
          <label htmlFor="crawler-request-interval">请求间隔</label>
          <ParameterHelp label="请求间隔">同一站点的页面请求间隔。默认 2 秒，填 -1 取消间隔，或填写 0.1–60 秒。</ParameterHelp>
        </div>
        <div className="crawler-settings-value">
          <Input id="crawler-request-interval" type="number" step="any" value={interval} onChange={setInterval} disabled={busy} />
          <span>秒</span>
        </div>
      </div>
      <div className="crawler-settings-row">
        <div className="crawler-settings-label">
          <label htmlFor="crawler-request-timeout">请求超时</label>
          <ParameterHelp label="请求超时">单次请求允许等待的时间。默认 30 秒，可设置为 5–300 秒。</ParameterHelp>
        </div>
        <div className="crawler-settings-value">
          <Input id="crawler-request-timeout" type="number" value={timeout} onChange={setTimeout} disabled={busy} />
          <span>秒</span>
        </div>
      </div>
      <div className="crawler-settings-row">
        <div className="crawler-settings-label">
          <label htmlFor="crawler-software-timeout">{t('softwareDownloadTimeout')}</label>
          <ParameterHelp label={t('softwareDownloadTimeout')}>{t('softwareDownloadTimeoutHint')}</ParameterHelp>
        </div>
        <div className="crawler-settings-value">
          <Input id="crawler-software-timeout" type="number" min={0} step={1} value={softwareTimeout} onChange={setSoftwareTimeout} disabled={busy} />
          <span>秒</span>
        </div>
      </div>
      {[
        { id: 'detail', label: '详情采集并发', limit: 6, value: detail, change: setDetail },
        { id: 'images', label: '图片下载并发', limit: 4, value: images, change: setImages },
      ].map(parameter => <div key={parameter.id} className="crawler-settings-row">
        <div className="crawler-settings-label">
          <label htmlFor={`crawler-concurrency-${parameter.id}`}>{parameter.label}</label>
          <ParameterHelp label={parameter.label}>{`全局并发上限。填 0 按电脑可用核心数自动设置，也可填 1–${parameter.limit}。`}</ParameterHelp>
        </div>
        <div className="crawler-settings-value">
          <Input id={`crawler-concurrency-${parameter.id}`} type="number" value={parameter.value} onChange={parameter.change} disabled={busy} />
          <span>{parameter.value === '0' ? '自动' : '个'}</span>
        </div>
      </div>)}
      {error && <p role="alert" className="text-[#c93a32]">{error}</p>}
      <div className="crawler-settings-actions"><Button variant="primary" disabled={busy || !checked.success}>保存</Button></div>
    </form>
  </Card>
}

function CollectedData() {
  const { clearCollectedData, toastMsg } = useStore()
  const [open, setOpen] = useState(false)
  const clear = async () => {
    const result = await clearCollectedData()
    if (!result.ok) throw new Error(result.message)
    setOpen(false)
    toastMsg('采集数据已清空')
  }

  return <Card>
    <CardHead title="采集数据" desc="清空本地采集任务、采集结果和同步记录"
      right={<Button variant="danger" onClick={() => setOpen(true)}><Trash2 className="size-3.5" /> 一键清空数据</Button>} />
    <DestructiveDialog open={open} onClose={() => setOpen(false)} title="清空采集数据" confirmLabel="确认清空" onConfirm={clear}>
      <div className="space-y-3">
        <p>此操作将永久删除本地采集任务、采集结果、下载记录、同步任务和同步日志。</p>
        <p>站点配置、采集规则、数据源和字段映射将保留。已下载的文件及已写入目标数据库的数据也将保留。</p>
      </div>
    </DestructiveDialog>
  </Card>
}

/* ---------- Rewrite prompts ---------- */
const CONTENT_VARIABLE = '{content}'

const promptTypes = [{ value: 'software', label: '软件' }, { value: 'game', label: '游戏' }]
const blankPrompt = () => ({ id: '', name: '', type: 'software', content: CONTENT_VARIABLE, createdAt: '' })

function Prompts({ t }: PropsLocale<'siteCrawler'>) {
  const { prompts, savePromptSettings, toastMsg } = useStore()
  const [confirmDeletion, deletionDialog] = useDestructiveAction()
  const [keyword, setKeyword] = useState('')
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const filterId = useId()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const filtered = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter(prompt =>
    (!type || prompt.type === type) &&
    prompt.name.toLowerCase().includes(query.toLowerCase()),
  )
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const items = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const resetQuery = () => {
    setKeyword('')
    setQuery('')
    setPage(1)
  }

  const persist = async (records) => {
    if (saving) return false
    setSaving(true)
    try { return await savePromptSettings(records) }
    finally { setSaving(false) }
  }

  const save = async () => {
    if (!draft || !draft.name.trim()) return
    if (!draft.content.includes(CONTENT_VARIABLE)) return toastMsg('提示词内容必须包含 {content}', 'error')
    const entry = { ...draft, name: draft.name.trim(), id: draft.id || crypto.randomUUID(), createdAt: draft.createdAt || now() }
    if (draft.id && prompts.find(item => item.id === draft.id)?.type !== entry.type) entry.isDefault = false
    const records = draft.id ? prompts.map(prompt => prompt.id === draft.id ? entry : prompt) : [...prompts, entry]
    if (await persist(records)) {
      setDraft(null)
      if (!draft.id) resetQuery()
      toastMsg('提示词已保存')
    }
  }

  const remove = async (prompt) => {
    const remaining = prompts.filter(item => item.id !== prompt.id)
    if (!await persist(remaining)) throw new Error('提示词删除失败，请重试')
    toastMsg('提示词已删除')
  }

  return <>
    <SiteListLayout t={t} heading={t('promptQueryType')} allLabel={t('promptQueryAllTypes')}
      sites={promptTypes.map(item => ({ id: item.value, name: item.label }))} selected={type}
      onSelect={value => { setType(value); setPage(1) }}>
    <div className="crawler-prompt-page">
    <FilterBar t={t} onQuery={() => { setQuery(keyword.trim()); setPage(1) }} onReset={resetQuery}
      actions={<Button variant="primary" onClick={() => setDraft({ ...blankPrompt(), type: type || 'software' })}><Plus className="size-3.5" /> 新增提示词</Button>}>
      <FilterField label={t('keyword')} htmlFor={`${filterId}-keyword`}>
        <Input id={`${filterId}-keyword`} value={keyword} onChange={setKeyword} placeholder={t('promptQueryPlaceholder')} />
      </FilterField>
    </FilterBar>
    <div className="crawler-prompt-scroll">
      {items.length ? <div className="crawler-prompt-grid">{items.map(prompt => <Card key={prompt.id} className="min-w-0 p-4">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium" title={prompt.name}>{prompt.name}</span>
          {prompt.isDefault && <Badge tone="green">{t('defaultPrompt')}</Badge>}
          <Badge>{prompt.type === 'game' ? '游戏' : '软件'}</Badge>
        </div>
        <div className="mt-3 whitespace-nowrap text-[12px] text-mute">创建时间 {prompt.createdAt}</div>
        <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          {!prompt.isDefault && <Button disabled={saving} variant="outline" onClick={() => void persist(prompts.map(item =>
            item.type === prompt.type ? { ...item, isDefault: item.id === prompt.id } : item))}>{t('setDefaultPrompt')}</Button>}
          <Button disabled={saving} variant="outline" onClick={() => setDraft({ ...prompt })}>编辑</Button>
          <Button disabled={saving} variant="danger" onClick={() => confirmDeletion({ title: '删除提示词', children: `确定删除提示词“${prompt.name}”吗？`, onConfirm: () => remove(prompt) })}><Trash2 className="size-3.5" /> 删除</Button>
        </div>
      </Card>)}</div> : <Empty text={prompts.length ? '没有符合条件的提示词' : '暂无提示词'} />}
    </div>
    <Card className="px-4 py-3"><Pagination page={currentPage} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1) }} /></Card>
    </div>
    </SiteListLayout>
    {deletionDialog}
    {draft && <Modal open onClose={() => { if (!saving) setDraft(null) }} title={draft.id ? '编辑提示词' : '新增提示词'} width={640}
      footer={<><Button variant="outline" disabled={saving} onClick={() => setDraft(null)}>取消</Button><Button variant="primary" disabled={saving || !draft.name.trim()} onClick={() => void save()}>保存</Button></>}>
      <div className="space-y-4">
        <Field label="标题" required><Input value={draft.name} onChange={name => setDraft({ ...draft, name })} /></Field>
        <Field label="类型" required><Select value={draft.type} onChange={type => setDraft({ ...draft, type })} options={promptTypes} /></Field>
        <Field label="提示词内容" required hint="使用 {content} 作为原文占位符"><Textarea rows={10} value={draft.content} onChange={content => setDraft({ ...draft, content })} /></Field>
      </div>
    </Modal>}
  </>
}

/* ---------- Proxies ---------- */
const PROTOCOLS = ['HTTP', 'HTTPS', 'SOCKS5'] as const

function Proxies() {
  const { proxies, setProxies, toastMsg } = useStore()
  const [confirmDeletion, deletionDialog] = useDestructiveAction()
  const [enabled, setEnabled] = useState(true)
  const [mode, setMode] = useState<'req' | 'task' | 'fail'>('req')
  const [form, setForm] = useState({ protocol: 'HTTP' as Proxy['protocol'], host: '', port: '', user: '', pass: '' })
  const [importOpen, setImportOpen] = useState(false)
  const [bulk, setBulk] = useState('')

  const up = (id: string, p: Partial<Proxy>) => setProxies(ps => ps.map(x => (x.id === id ? { ...x, ...p } : x)))
  const test = (id: string) => {
    up(id, { status: 'testing' })
    setTimeout(() => {
      const ok = Math.random() > 0.25
      up(id, ok ? { status: 'ok', latency: 80 + Math.floor(Math.random() * 300) } : { status: 'fail', latency: undefined })
    }, 900 + Math.random() * 600)
  }
  const validForm = /^[\w.-]+$/.test(form.host) && /^\d{2,5}$/.test(form.port)
  const add = () => {
    if (!validForm) return
    const p: Proxy = { id: uid('x'), protocol: form.protocol, host: form.host, port: form.port, user: form.user, enabled: true, status: 'unknown' }
    setProxies(ps => [...ps, p])
    setForm({ ...form, host: '', port: '', user: '', pass: '' })
    test(p.id)
  }
  const doImport = () => {
    const parsed: Proxy[] = []
    bulk.split('\n').map(l => l.trim()).filter(Boolean).forEach((l) => {
      const m = l.match(/^(https?|socks5):\/\/(?:([^:@]+)(?::[^@]*)?@)?([\w.-]+):(\d{2,5})$/i)
      if (m) parsed.push({ id: uid('x'), protocol: m[1].toUpperCase() as Proxy['protocol'], user: m[2] ?? '', host: m[3], port: m[4], enabled: true, status: 'unknown' })
    })
    if (!parsed.length) return toastMsg('没有识别到有效的代理地址', 'error')
    setProxies(ps => [...ps, ...parsed])
    setImportOpen(false)
    setBulk('')
    toastMsg(`已导入 ${parsed.length} 个代理`)
  }
  const okCount = proxies.filter(p => p.enabled && p.status === 'ok').length

  return (
    <div className="space-y-4">
      {deletionDialog}
      <Card className="grid grid-cols-[1fr_auto_auto] items-center gap-8 px-5 py-4">
        <div className="flex items-center gap-3">
          <Toggle on={enabled} onChange={setEnabled} />
          <div>
            <div className="text-[14px] font-medium">采集使用代理 IP</div>
            <div className="text-[12px] text-mute">{enabled ? `可用 ${okCount} / 已启用 ${proxies.filter(p => p.enabled).length}` : '关闭后直接使用本机网络'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-[#4b4f56]">
          轮换策略
          <Segmented value={mode} onChange={setMode} options={[{ value: 'req', label: '每次请求' }, { value: 'task', label: '每个任务' }, { value: 'fail', label: '失败时切换' }]} />
        </div>
        <Button variant="outline" onClick={() => proxies.filter(p => p.enabled).forEach(p => test(p.id))}><Zap className="size-3.5" /> 全部检测</Button>
      </Card>

      <Card className={cx('overflow-hidden', !enabled && 'opacity-60')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="text-[14px] font-semibold">代理列表</div>
          <Button variant="ghost" onClick={() => setImportOpen(true)}><Upload className="size-3.5" /> 批量导入</Button>
        </div>
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]"><tr><Th>协议</Th><Th>地址</Th><Th>认证</Th><Th>状态</Th><Th>启用</Th><Th className="text-right">操作</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {proxies.map(p => (
              <tr key={p.id}>
                <Td><Badge>{p.protocol}</Badge></Td>
                <Td className="font-mono text-[12.5px]">{p.host}:{p.port}</Td>
                <Td className="text-[12.5px] text-[#5b5f66]">{p.user ? `${p.user} / ••••••` : <span className="text-mute">无</span>}</Td>
                <Td>
                  {p.status === 'ok' && <span className="flex items-center gap-1.5 text-[12.5px] text-[#1a8a4a]"><CheckCircle2 className="size-3.5" /> 可用 · {p.latency}ms</span>}
                  {p.status === 'fail' && <span className="flex items-center gap-1.5 text-[12.5px] text-[#c93a32]"><XCircle className="size-3.5" /> 不可用</span>}
                  {p.status === 'testing' && <span className="flex items-center gap-1.5 text-[12.5px] text-brand"><Loader2 className="size-3.5 animate-spin" /> 检测中</span>}
                  {p.status === 'unknown' && <span className="text-[12.5px] text-mute">未检测</span>}
                </Td>
                <Td><Toggle on={p.enabled} onChange={v => up(p.id, { enabled: v })} /></Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" className="h-7 px-2" disabled={p.status === 'testing'} onClick={() => test(p.id)}><Zap className="size-3.5" /> 检测</Button>
                    <Button variant="ghost" className="h-7 px-2 text-[#c93a32] hover:bg-[#fdf4f3]" onClick={() => confirmDeletion({ title: '删除代理', children: `确定删除代理 ${p.host}:${p.port} 吗？`, onConfirm: () => setProxies(ps => ps.filter(x => x.id !== p.id)) })}><Trash2 className="size-3.5" /></Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!proxies.length && <Empty text="还没有代理 IP" />}
        <div className="grid grid-cols-[110px_1fr_100px_1fr_1fr_auto] items-end gap-2 border-t border-line bg-[#fafbfc] px-5 py-3.5">
          <Field label="协议"><Select value={form.protocol} onChange={v => setForm({ ...form, protocol: v as Proxy['protocol'] })} options={PROTOCOLS.map(p => ({ value: p, label: p }))} /></Field>
          <Field label="主机"><Input value={form.host} onChange={v => setForm({ ...form, host: v })} mono placeholder="1.2.3.4" /></Field>
          <Field label="端口"><Input value={form.port} onChange={v => setForm({ ...form, port: v })} mono placeholder="8080" /></Field>
          <Field label="用户名"><Input value={form.user} onChange={v => setForm({ ...form, user: v })} placeholder="可选" /></Field>
          <Field label="密码"><Input type="password" value={form.pass} onChange={v => setForm({ ...form, pass: v })} placeholder="可选" /></Field>
          <Button variant="primary" className="h-9" disabled={!validForm} onClick={add}><Plus className="size-3.5" /> 添加</Button>
        </div>
      </Card>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="批量导入代理" footer={<><Button variant="outline" onClick={() => setImportOpen(false)}>取消</Button><Button variant="primary" onClick={doImport}>导入</Button></>}>
        <Field label="每行一个" hint="格式：protocol://[user:pass@]host:port，支持 http / https / socks5">
          <Textarea mono rows={8} value={bulk} onChange={setBulk} placeholder={'http://user:pass@1.2.3.4:8080\nsocks5://5.6.7.8:1080'} />
        </Field>
      </Modal>
    </div>
  )
}
