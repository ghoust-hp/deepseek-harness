// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useMemo, useState } from 'react'
import {
  Plus, Pencil, Trash2, FlaskConical, Play, Save, Code2, Table2, Terminal, CheckCircle2, XCircle,
  Loader2, List, FileText, RotateCcw, Copy,
} from 'lucide-react'
import { DestructiveDialog, Card, Badge, Button, Field, FilterBar, FilterField, Input, Select, Th, Td, Empty, Modal, cx } from '../ui.tsx'
import {
  useStore, now, genListPy, genDetailPy, DEFAULT_DETAIL_FIELDS, FIXED_DETAIL_FIELD_META,
  type Rule, type ListRule, type DetailRule, type DetailField,
} from '../store.tsx'

type Step = 'list' | 'detail'
type Init = { ruleId: string; siteId: string; step: Step } | null

export default function Rules({ tab, setTab }: { tab: number; setTab: (n: number) => void }) {
  const [init, setInit] = useState<Init>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [genKey, setGenKey] = useState(0)
  const open = (i: Init) => {
    setInit(i)
    setGenKey((k) => k + 1)
    setEditorOpen(true)
  }
  return <>
    <RuleList onNew={() => open(null)} onEdit={(r) => open({ ruleId: r.id, siteId: r.siteId, step: r.type })} />
    <Modal open={editorOpen} onClose={() => setEditorOpen(false)} title={init ? '编辑采集规则' : '新增采集规则'} width={820}>
      <Generator key={genKey} init={init} onSaved={() => setEditorOpen(false)} />
    </Modal>
  </>
}

/* ---------------- Rule list ---------------- */
function RuleList({ onNew, onEdit }: { onNew: () => void; onEdit: (r: Rule) => void }) {
  const { rules, deleteRule, sites, siteName, tasks, toastMsg } = useStore()
  const [site, setSite] = useState('')
  const [del, setDel] = useState<Rule | null>(null)
  const list = rules.filter((r) => !site || r.siteId === site)

  return (
    <div className="space-y-4">
      <FilterBar actions={<Button variant="primary" onClick={onNew}><Plus className="size-3.5" /> 新建采集规则</Button>}><FilterField label="采集站点" className="w-56"><Select value={site} onChange={setSite} placeholder="全部站点" options={sites.map((s) => ({ value: s.id, label: s.name }))} /></FilterField></FilterBar>
      <Card className="overflow-hidden">
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th>规则名称</Th><Th>类型</Th><Th>所属站点</Th><Th>规则摘要</Th><Th>Python 测试</Th><Th>更新时间</Th><Th className="text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((r) => (
              <tr key={r.id} className="hover:bg-[#fafbfc]">
                <Td className="font-medium">{r.name}</Td>
                <Td>{r.type === 'list' ? <Badge tone="blue"><List className="size-3" /> 列表页</Badge> : <Badge tone="violet"><FileText className="size-3" /> 详情页</Badge>}</Td>
                <Td>{siteName(r.siteId)}</Td>
                <Td className="max-w-[260px] truncate font-mono text-[12px] text-[#5b5f66]">
                  {r.type === 'list' ? `${r.source.type === 'api' ? '接口分页' : '点击分页'} · 标题和详情地址` : `${r.fields.length} 个字段 · ${r.fields.map((f) => f.key).join(', ')}`}
                </Td>
                <Td>{r.tested ? <Badge tone="green" dot>通过</Badge> : <Badge tone="amber" dot>未测试</Badge>}</Td>
                <Td className="text-[12.5px] text-mute tabular-nums">{r.updatedAt}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" className="h-7 px-2" onClick={() => onEdit(r)}><Pencil className="size-3.5" /> 编辑</Button>
                    <Button variant="ghost" className="h-7 px-2 text-[#c93a32] hover:bg-[#fdf4f3]" onClick={() => setDel(r)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!list.length && <Empty text="暂无采集规则" action={<Button variant="primary" onClick={onNew}><Plus className="size-3.5" /> 新建采集规则</Button>} />}
      </Card>
      <DestructiveDialog open={!!del} onClose={() => setDel(null)} title="删除规则" onConfirm={async () => { if (del && await deleteRule(del)) { setDel(null); toastMsg('规则已删除') } }}>
        <p>确定删除规则 <b>{del?.name}</b> 吗？
          {del && tasks.some((t) => t.listRuleId === del.id || t.detailRuleId === del.id) && <span className="mt-2 block text-[12.5px] text-[#b36b00]">有采集任务正在引用该规则。</span>}
        </p>
      </DestructiveDialog>
    </div>
  )
}

/* ---------------- Generator ---------------- */
type Run = { status: 'idle' | 'running' | 'ok' | 'fail'; lines: string[]; ms?: number; exitCode?: number | null; signal?: string | null; timedOut?: boolean }
type StepState = {
  ai: 'idle' | 'gen' | 'test'; aiStep: number; preview: unknown; error: string | null
  code: string | null; run: Run; panel: 'preview' | 'code' | 'run'
}
const freshStep = (): StepState => ({ ai: 'idle', aiStep: 0, preview: null, error: null, code: null, run: { status: 'idle', lines: [] }, panel: 'preview' })

type ListForm = { id?: string; name: string; source: ListRule['source'] }
type DetailForm = { id?: string; name: string; sampleUrl: string; contentType?: DetailRule['contentType']; fields: DetailField[] }

const emptySource = (url = ''): ListRule['source'] => ({ type: 'click', url, titleRule: '', detailUrlRule: '' })

function Generator({ init, onSaved }: { init: Init; onSaved: () => void }) {
  const { sites, rules, saveRule, toastMsg, testListSource, testDetailSource, runPythonRule } = useStore()
  const [siteId, setSiteId] = useState(init?.siteId ?? '')
  const [step, setStep] = useState<Step>(init?.step ?? 'list')
  const [lf, setLf] = useState<ListForm>({ name: '', source: emptySource() })
  const [df, setDf] = useState<DetailForm>({ name: '', sampleUrl: '', fields: DEFAULT_DETAIL_FIELDS.map((field) => ({ ...field })) })
  const [st, setSt] = useState<Record<Step, StepState>>({ list: freshStep(), detail: freshStep() })
  const site = sites.find((s) => s.id === siteId)
  const patch = (s: Step, p: Partial<StepState>) => setSt((o) => ({ ...o, [s]: { ...o[s], ...p } }))

  // Load only the rule being edited. New list and detail rules remain independent.
  useEffect(() => {
    if (!siteId) return
    const s = sites.find((x) => x.id === siteId)!
    const editing = init ? rules.find((r) => r.id === init.ruleId) : undefined
    const lr = editing?.type === 'list' ? editing as ListRule : undefined
    const dr = editing?.type === 'detail' ? editing as DetailRule : undefined
    setLf(lr ? { id: lr.id, name: lr.name, source: structuredClone(lr.source) } : { id: editing?.id, name: `${s.name} 列表`, source: emptySource(s.url) })
    setDf(dr ? { id: dr.id, name: dr.name, sampleUrl: dr.sampleUrl, contentType: dr.contentType, fields: DEFAULT_DETAIL_FIELDS.map((f) => ({ ...f })) } : { id: editing?.id, name: `${s.name} 详情`, sampleUrl: '', fields: DEFAULT_DETAIL_FIELDS.map((f) => ({ ...f })) })
    setSt({ list: { ...freshStep(), code: lr?.code ?? null, run: lr?.tested ? { status: 'ok', lines: ['上次测试通过'] } : { status: 'idle', lines: [] } }, detail: { ...freshStep(), code: dr?.code ?? null, run: dr?.tested ? { status: 'ok', lines: ['上次测试通过'] } : { status: 'idle', lines: [] } } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, init?.ruleId])

  const genCode = useMemo(() => (step === 'list' ? genListPy(lf, site?.name ?? '', site?.url ?? '') : genDetailPy(df, site?.name ?? '')), [step, lf, df, site])
  const cur = st[step]
  const code = cur.code ?? ''

  const missing = step === 'list'
    ? [...(!lf.source.url.trim() ? ['分页地址'] : [])]
    : [...(!df.sampleUrl.trim() ? ['详情页地址'] : [])]

  const aiTest = async () => {
    const s = step
    if (missing.length) {
      patch(s, { error: `缺少必填项：${missing.join('、')}`, panel: 'preview', preview: null })
      return
    }
    patch(s, { ai: 'test', error: null, panel: 'preview' })
    if (s === 'list') {
      const result = await testListSource(siteId, lf.source)
      if (!result.ok) {
        patch(s, { ai: 'idle', error: result.message, preview: null, code: null, run: { status: 'fail', lines: [result.message] } })
        return
      }
      const source = { ...lf.source, titleRule: result.value.detected.titleField, detailUrlRule: result.value.detected.urlField }
      setLf((current) => ({ ...current, source }))
      patch(s, { ai: 'idle', preview: result.value.items.slice(0, 5), code: genListPy({ source }, site?.name ?? '', site?.url ?? ''), run: { status: 'ok', lines: ['抓取测试通过，已识别标题和详情地址并生成 Python 代码'] } })
      toastMsg('测试通过，已自动生成 Python 代码')
      return
    }
    const result = await testDetailSource(siteId, df.sampleUrl)
    if (!result.ok) {
      patch(s, { ai: 'idle', error: result.message, preview: null, code: null, run: { status: 'fail', lines: [result.message] } })
      return
    }
    patch(s, { ai: 'idle', preview: result.value.fields, code: genCode, run: { status: 'ok', lines: ['详情页抓取测试通过，已生成 Python 代码'] } })
    toastMsg('测试通过，已自动生成 Python 代码')
  }

  const runPy = async () => {
    const s = step
    const c = code
    const arg = s === 'list' ? '1' : df.sampleUrl
    const command = `$ python3 - ${arg}`
    patch(s, { panel: 'run', run: { status: 'running', lines: [command] } })
    const result = await runPythonRule(c, s, arg)
    if (!result.ok) {
      patch(s, { run: { status: 'fail', lines: [command, result.message] } })
      return
    }
    const value = result.value
    const lines = [command]
    if (value.stdout) lines.push(...value.stdout.replace(/\n$/, '').split('\n'))
    if (value.stderr) lines.push(...value.stderr.replace(/\n$/, '').split('\n'))
    if (value.stdoutTruncated) lines.push('[stdout 输出超过上限，已截断]')
    if (value.stderrTruncated) lines.push('[stderr 输出超过上限，已截断]')
    if (value.timedOut) lines.push('[运行超过 30 秒，已终止]')
    if (value.signal) lines.push(`[终止信号 ${value.signal}]`)
    const ok = !value.timedOut && value.signal === null && value.exitCode === 0
    patch(s, { run: { status: ok ? 'ok' : 'fail', lines, ms: value.durationMs, exitCode: value.exitCode, signal: value.signal, timedOut: value.timedOut } })
  }

  const save = async () => {
    if (!siteId) return
    const tested = cur.run.status === 'ok'
    const customCode = cur.code ?? undefined
    if (step === 'list') {
      if (!lf.name.trim()) return toastMsg('请填写规则名称', 'error')
      const id = lf.id ?? crypto.randomUUID()
      const r: ListRule = { id, siteId, type: 'list', name: lf.name, source: lf.source, tested, updatedAt: now(), code: customCode }
      if (!await saveRule(r)) return
      setLf((f) => ({ ...f, id }))
    } else {
      if (!df.name.trim()) return toastMsg('请填写规则名称', 'error')
      const id = df.id ?? crypto.randomUUID()
      if (!df.contentType) return toastMsg('请选择内容类型', 'error')
      const r: DetailRule = { id, siteId, type: 'detail', name: df.name, sampleUrl: df.sampleUrl, contentType: df.contentType, fields: df.fields, tested, updatedAt: now(), code: customCode }
      if (!await saveRule(r)) return
      setDf((f) => ({ ...f, id }))
    }
    toastMsg(`${step === 'list' ? '列表页' : '详情页'}规则已保存${tested ? '' : '（Python 未测试通过）'}`)
    onSaved()
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4">
        <Field label="采集站点" required>
          <Select value={siteId} onChange={setSiteId} placeholder="请选择站点" options={sites.map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
        <Field label="规则类型" required>
          <Select value={step} onChange={(value) => setStep(value as Step)} options={[{ value: 'list', label: '列表页' }, { value: 'detail', label: '详情页' }]} />
        </Field>
      </div>

      {!siteId ? <Empty text="请先选择采集站点" /> : (
        <>
          <div className="space-y-4 rounded-xl border border-line p-4">
              {step === 'list' ? (
                <>
                  <Field label="规则名称" required><Input value={lf.name} onChange={(v) => setLf({ ...lf, name: v })} /></Field>
                  <Field label="分页方式" required><Select value={lf.source.type} onChange={(type) => setLf({ ...lf, source: { ...lf.source, type: type as ListRule['source']['type'] } })} options={[{ value: 'api', label: '接口分页' }, { value: 'click', label: '点击分页' }]} /></Field>
                  <Field label={lf.source.type === 'api' ? '接口地址' : '列表地址'} required hint={<>地址支持使用 <code className="font-mono">{'{page}'}</code> 作为页码占位符</>}><Input value={lf.source.url} onChange={(url) => setLf({ ...lf, source: { ...lf.source, url } })} mono placeholder="https://example.com/list?page={page}" /></Field>
                  <div className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[12px] text-mute">测试抓取时自动识别标题和详情地址，无需手动配置</div>
                </>
              ) : (
                <>
                  <Field label="规则名称" required><Input value={df.name} onChange={(v) => setDf({ ...df, name: v })} /></Field>
                  <Field label="内容类型" required><Select value={df.contentType ?? ''} placeholder="请选择内容类型" onChange={contentType => setDf({ ...df, contentType })} options={[{ value: 'software', label: '软件' }, { value: 'game', label: '游戏' }]} /></Field>
                  <Field label="样例详情页 URL" required>
                    <Input value={df.sampleUrl} onChange={(v) => setDf({ ...df, sampleUrl: v })} mono placeholder={`${site?.url}/app/xxx`} />
                  </Field>
                  <div>
                    <div className="mb-1.5 text-[12px] font-medium text-[#4b4f56]">固定抓取字段</div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-line p-3">
                      {FIXED_DETAIL_FIELD_META.map(([key, label]) => (
                        <div key={key} className="min-w-0 rounded-md bg-[#fafbfc] px-2.5 py-2">
                          <code className="block truncate font-mono text-[11.5px] text-brand">{key}</code>
                          <span className="mt-0.5 block text-[11.5px] text-mute">{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
              {cur.error && <div className="flex items-start gap-2 rounded-lg bg-[#fdeceb] px-3 py-2 text-[12.5px] text-[#a8322b]"><XCircle className="mt-0.5 size-3.5 shrink-0" />{cur.error}</div>}
              <Button variant="outline" className="w-full justify-center" onClick={aiTest} disabled={cur.ai !== 'idle'}>
                {cur.ai === 'test' ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />} 测试抓取
              </Button>
          </div>

          <div className="overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between border-b border-line px-3">
              <div className="flex">
                {([['preview', Table2, '抓取预览'], ['code', Code2, 'Python 代码'], ['run', Terminal, '运行测试']] as const).map(([k, I, l]) => (
                  <button key={k} onClick={() => patch(step, { panel: k })} className={cx('relative flex items-center gap-1.5 px-3 py-3 text-[13px]', cur.panel === k ? 'text-brand' : 'text-[#5b5f66] hover:text-ink')}>
                    <I className="size-3.5" /> {l}
                    {k === 'run' && cur.run.status === 'ok' && <span className="size-1.5 rounded-full bg-[#22a35a]" />}
                    {k === 'run' && cur.run.status === 'fail' && <span className="size-1.5 rounded-full bg-[#c93a32]" />}
                    {cur.panel === k && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                {cur.panel === 'code' && cur.code !== null && <Button variant="ghost" onClick={() => patch(step, { code: genCode })}><RotateCcw className="size-3.5" /> 按规则重新生成</Button>}
                {cur.panel === 'code' && <Button variant="ghost" onClick={() => { navigator.clipboard?.writeText(code); toastMsg('已复制代码') }}><Copy className="size-3.5" /></Button>}
                <Button variant="outline" onClick={runPy} disabled={!code || cur.run.status === 'running'}>{cur.run.status === 'running' ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} 运行测试</Button>
              </div>
            </div>

            <div className="min-h-[460px]">
              {cur.panel === 'preview' && <Preview step={step} state={cur} />}
              {cur.panel === 'code' && !code && <div className="flex h-[460px] items-center justify-center text-[13px] text-mute">测试抓取成功后自动生成 Python 代码</div>}
              {cur.panel === 'code' && code && (
                <div className="scroll-thin max-h-[560px] overflow-auto bg-[#fbfbfc]">
                  <div className="flex min-w-max">
                    <div className="select-none py-3 pr-3 pl-4 text-right font-mono text-[12px] leading-[1.7] text-[#c0c4ca]">
                      {code.split('\n').map((_, i) => <div key={i}>{i + 1}</div>)}
                    </div>
                    <textarea
                      spellCheck={false}
                      value={code}
                      onChange={(e) => patch(step, { code: e.target.value, run: { status: 'idle', lines: [] } })}
                      rows={code.split('\n').length}
                      className="min-w-[640px] flex-1 resize-none overflow-hidden bg-transparent py-3 pr-4 font-mono text-[12px] leading-[1.7] whitespace-pre text-[#2b2f35] outline-none"
                    />
                  </div>
                </div>
              )}
              {cur.panel === 'run' && (
                <div className="flex h-full flex-col">
                  <div className="scroll-thin max-h-[500px] min-h-[420px] overflow-auto bg-[#1e2127] p-4 font-mono text-[12px] leading-[1.7]">
                    {cur.run.lines.length ? cur.run.lines.map((l, i) => (
                      <div key={i} className={cx('whitespace-pre', l.startsWith('$') ? 'text-[#8ea2ff]' : /Error|Traceback|File "/.test(l) ? 'text-[#ff8a80]' : l.startsWith('[') ? 'text-[#9aa3ae]' : 'text-[#e6e8eb]')}>{l}</div>
                    )) : <div className="text-[#6b7078]">点击「运行测试」在沙箱中执行生成的 Python 代码</div>}
                    {cur.run.status === 'running' && <Loader2 className="mt-1 size-3.5 animate-spin text-[#8ea2ff]" />}
                  </div>
                  {(cur.run.status === 'ok' || cur.run.status === 'fail') && cur.run.ms !== undefined && (
                    <div className={cx('flex items-center gap-2 px-4 py-2.5 text-[12.5px]', cur.run.status === 'ok' ? 'bg-[#f6fbf8] text-[#1a8a4a]' : 'bg-[#fdf4f3] text-[#c93a32]')}>
                      {cur.run.status === 'ok' ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}
                      {cur.run.status === 'ok' ? '运行正常' : cur.run.timedOut ? '运行超时' : '运行失败'}
                      {cur.run.exitCode !== undefined && <> · 退出码 {cur.run.exitCode === null ? '无' : cur.run.exitCode}</>}
                      {cur.run.signal && <> · 信号 {cur.run.signal}</>} · 耗时 {(cur.run.ms / 1000).toFixed(1)}s
                      {cur.run.status === 'ok' && <span className="text-mute">· 保存后规则标记为「测试通过」</span>}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" onClick={save}><Save className="size-3.5" /> 保存规则</Button>
          </div>
        </>
      )}
    </div>
  )
}

function Preview({ step, state }: { step: Step; state: StepState }) {
  if (state.ai === 'test') return <div className="flex h-[460px] flex-col items-center justify-center gap-2 text-[13px] text-mute"><Loader2 className="size-5 animate-spin text-brand" /> 正在按规则抓取样例页面…</div>
  if (!state.preview) return <div className="flex h-[460px] items-center justify-center text-[13px] text-mute">配置规则后点击“测试抓取”查看结果</div>
  if (step === 'list') {
    const rows = state.preview as { title: string; url: string }[]
    return (
      <div>
        <div className="flex items-center gap-2 px-5 py-3 text-[12.5px] text-[#1a8a4a]"><CheckCircle2 className="size-3.5" /> 第 1 页解析到 24 条，展示前 {rows.length} 条</div>
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-y border-line bg-[#fafbfc]"><tr><Th>#</Th><Th>标题</Th><Th>详情页地址</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}><Td className="text-mute">{i + 1}</Td><Td>{r.title}</Td><Td className="font-mono text-[12px] text-brand">{r.url}</Td></tr>
            ))}
          </tbody>
        </table></div>
      </div>
    )
  }
  const obj = state.preview as Record<string, string | string[]>
  return (
    <div>
      <div className="flex items-center gap-2 px-5 py-3 text-[12.5px] text-[#1a8a4a]"><CheckCircle2 className="size-3.5" /> 成功抽取 {Object.keys(obj).length} 个字段</div>
      <div className="divide-y divide-line border-t border-line">
        {Object.entries(obj).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[150px_1fr] gap-3 px-5 py-2.5">
            <code className="font-mono text-[12px] text-[#4b4f56]">{k}</code>
            <div className="min-w-0 text-[12.5px] break-all text-ink">
              {Array.isArray(v) ? <div className="flex flex-wrap gap-1.5">{v.map((x) => <Badge key={x}>{x}</Badge>)}</div> : v}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
