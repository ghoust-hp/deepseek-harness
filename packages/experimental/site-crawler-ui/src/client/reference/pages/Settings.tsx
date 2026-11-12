// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useState } from 'react'
import { Plus, Trash2, CheckCircle2, XCircle, Loader2, Zap, Upload, Star, Save } from 'lucide-react'
import { Card, CardHead, Badge, Button, Field, Input, Textarea, Select, Toggle, Segmented, Modal, Th, Td, Empty, cx } from '../ui.tsx'
import { useStore, uid, now, type Proxy } from '../store.tsx'

export default function Settings({ tab }: { tab: number }) {
  if (tab === 0) return <Prompts />
  return <Proxies />
}

/* ---------- Rewrite prompts ---------- */
const CONTENT_VARIABLE = '{content}'

function Prompts() {
  const { prompts, setPrompts, activePrompt, setActivePrompt, articles, toastMsg } = useStore()
  const sorted = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const [selId, setSelId] = useState(activePrompt)
  const sel = prompts.find((p) => p.id === selId) ?? sorted[0]
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState({ name: sel.name, content: sel.content, note: sel.note })
  const dirty = creating || draft.name !== sel.name || draft.content !== sel.content || draft.note !== sel.note

  const choose = (id: string) => {
    const p = prompts.find((x) => x.id === id)!
    setSelId(id)
    setCreating(false)
    setDraft({ name: p.name, content: p.content, note: p.note })
  }
  const startCreate = () => {
    setCreating(true)
    setSelId('')
    setDraft({ name: '', content: `请根据以下原始内容进行仿写：\n\n${CONTENT_VARIABLE}`, note: '' })
  }
  const save = () => {
    if (!draft.content.includes(CONTENT_VARIABLE)) return toastMsg('提示词内容必须包含 {content}')
    if (creating) {
      const p = { id: uid('p'), name: draft.name.trim(), content: draft.content, note: draft.note.trim(), createdAt: now() }
      setPrompts((ps) => [...ps, p])
      setSelId(p.id)
      setCreating(false)
    } else {
      setPrompts((ps) => ps.map((p) => p.id === sel.id ? { ...p, name: draft.name.trim(), content: draft.content, note: draft.note.trim() } : p))
    }
    toastMsg('提示词已保存')
  }
  const usage = (name: string) => articles.filter((a) => a.promptVersion === name).length

  return (
    <div className="grid grid-cols-[300px_1fr] gap-4">
      <Card className="self-start">
        <CardHead title="仿写提示词" desc="仿写时可选择任意提示词" right={<Button variant="primary" onClick={startCreate}><Plus className="size-3.5" /> 新增</Button>} />
        <div className="p-1.5">
          {sorted.map((p) => (
            <button key={p.id} onClick={() => choose(p.id)} className={cx('w-full rounded-lg px-3 py-2.5 text-left', p.id === selId ? 'bg-[#f0f3ff]' : 'hover:bg-[#f7f7f8]')}>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium">{p.name}</span>
                {p.id === activePrompt && <Badge tone="blue"><Star className="size-3" /> 当前使用</Badge>}
                <span className="ml-auto text-[11.5px] text-mute tabular-nums">{p.createdAt.slice(5)}</span>
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-mute">{p.note || '暂无说明'}{usage(p.name) ? ` · 已用于 ${usage(p.name)} 篇` : ''}</div>
            </button>
          ))}
        </div>
      </Card>

      <Card className="self-start">
        <CardHead
          title={<span className="flex items-center gap-2">{creating ? '新增提示词' : `编辑 · ${sel.name}`}{dirty && <Badge tone="amber">未保存</Badge>}</span>}
          right={
            <div className="flex gap-2">
              {!creating && sel.id !== activePrompt && <Button variant="outline" onClick={() => { setActivePrompt(sel.id); toastMsg(`已将“${sel.name}”设为当前提示词`) }}><Star className="size-3.5" /> 设为当前</Button>}
              {!creating && sel.id !== activePrompt && <Button variant="danger" onClick={() => { setPrompts((ps) => ps.filter((p) => p.id !== sel.id)); choose(activePrompt); toastMsg(`已删除“${sel.name}”`) }}><Trash2 className="size-3.5" /></Button>}
            </div>
          }
        />
        <div className="space-y-4 p-5">
          <Field label="模板名称"><Input value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} /></Field>
          <Field label="提示词内容" hint="仿写时会用采集数据的 content 字段替换 {content}">
            <div className="mb-2 flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setDraft({ ...draft, content: draft.content + CONTENT_VARIABLE })} className="rounded-md bg-[#eef1ff] px-2 py-0.5 font-mono text-[11.5px] text-brand hover:bg-[#e2e7ff]">{CONTENT_VARIABLE}</button>
            </div>
            <Textarea mono rows={14} value={draft.content} onChange={(v) => setDraft({ ...draft, content: v })} />
          </Field>
          <Field label="说明"><Input value={draft.note} onChange={(v) => setDraft({ ...draft, note: v })} placeholder="可选" /></Field>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" disabled={!dirty} onClick={() => choose(activePrompt)}>取消</Button>
            <Button variant="primary" disabled={!dirty || !draft.name.trim() || !draft.content.trim()} onClick={save}><Save className="size-3.5" /> 保存</Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

/* ---------- Proxies ---------- */
const PROTOCOLS = ['HTTP', 'HTTPS', 'SOCKS5'] as const

function Proxies() {
  const { proxies, setProxies, toastMsg } = useStore()
  const [enabled, setEnabled] = useState(true)
  const [mode, setMode] = useState<'req' | 'task' | 'fail'>('req')
  const [form, setForm] = useState({ protocol: 'HTTP' as Proxy['protocol'], host: '', port: '', user: '', pass: '' })
  const [importOpen, setImportOpen] = useState(false)
  const [bulk, setBulk] = useState('')

  const up = (id: string, p: Partial<Proxy>) => setProxies((ps) => ps.map((x) => (x.id === id ? { ...x, ...p } : x)))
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
    setProxies((ps) => [...ps, p])
    setForm({ ...form, host: '', port: '', user: '', pass: '' })
    test(p.id)
  }
  const doImport = () => {
    const parsed: Proxy[] = []
    bulk.split('\n').map((l) => l.trim()).filter(Boolean).forEach((l) => {
      const m = l.match(/^(https?|socks5):\/\/(?:([^:@]+)(?::[^@]*)?@)?([\w.-]+):(\d{2,5})$/i)
      if (m) parsed.push({ id: uid('x'), protocol: m[1].toUpperCase() as Proxy['protocol'], user: m[2] ?? '', host: m[3], port: m[4], enabled: true, status: 'unknown' })
    })
    if (!parsed.length) return toastMsg('没有识别到有效的代理地址')
    setProxies((ps) => [...ps, ...parsed])
    setImportOpen(false)
    setBulk('')
    toastMsg(`已导入 ${parsed.length} 个代理`)
  }
  const okCount = proxies.filter((p) => p.enabled && p.status === 'ok').length

  return (
    <div className="space-y-4">
      <Card className="grid grid-cols-[1fr_auto_auto] items-center gap-8 px-5 py-4">
        <div className="flex items-center gap-3">
          <Toggle on={enabled} onChange={setEnabled} />
          <div>
            <div className="text-[14px] font-medium">采集使用代理 IP</div>
            <div className="text-[12px] text-mute">{enabled ? `可用 ${okCount} / 已启用 ${proxies.filter((p) => p.enabled).length}` : '关闭后直接使用本机网络'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-[#4b4f56]">
          轮换策略
          <Segmented value={mode} onChange={setMode} options={[{ value: 'req', label: '每次请求' }, { value: 'task', label: '每个任务' }, { value: 'fail', label: '失败时切换' }]} />
        </div>
        <Button variant="outline" onClick={() => proxies.filter((p) => p.enabled).forEach((p) => test(p.id))}><Zap className="size-3.5" /> 全部检测</Button>
      </Card>

      <Card className={cx('overflow-hidden', !enabled && 'opacity-60')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="text-[14px] font-semibold">代理列表</div>
          <Button variant="ghost" onClick={() => setImportOpen(true)}><Upload className="size-3.5" /> 批量导入</Button>
        </div>
        <table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]"><tr><Th>协议</Th><Th>地址</Th><Th>认证</Th><Th>状态</Th><Th>启用</Th><Th className="text-right">操作</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {proxies.map((p) => (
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
                <Td><Toggle on={p.enabled} onChange={(v) => up(p.id, { enabled: v })} /></Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" className="h-7 px-2" disabled={p.status === 'testing'} onClick={() => test(p.id)}><Zap className="size-3.5" /> 检测</Button>
                    <Button variant="ghost" className="h-7 px-2 text-[#c93a32] hover:bg-[#fdf4f3]" onClick={() => setProxies((ps) => ps.filter((x) => x.id !== p.id))}><Trash2 className="size-3.5" /></Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        {!proxies.length && <Empty text="还没有代理 IP" />}
        <div className="grid grid-cols-[110px_1fr_100px_1fr_1fr_auto] items-end gap-2 border-t border-line bg-[#fafbfc] px-5 py-3.5">
          <Field label="协议"><Select value={form.protocol} onChange={(v) => setForm({ ...form, protocol: v as Proxy['protocol'] })} options={PROTOCOLS.map((p) => ({ value: p, label: p }))} /></Field>
          <Field label="主机"><Input value={form.host} onChange={(v) => setForm({ ...form, host: v })} mono placeholder="1.2.3.4" /></Field>
          <Field label="端口"><Input value={form.port} onChange={(v) => setForm({ ...form, port: v })} mono placeholder="8080" /></Field>
          <Field label="用户名"><Input value={form.user} onChange={(v) => setForm({ ...form, user: v })} placeholder="可选" /></Field>
          <Field label="密码"><Input type="password" value={form.pass} onChange={(v) => setForm({ ...form, pass: v })} placeholder="可选" /></Field>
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
