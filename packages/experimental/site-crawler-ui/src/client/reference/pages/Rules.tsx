// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useMemo, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  Plus, Pencil, Trash2, FlaskConical, Play, Save, Code2, Table2, Terminal, CheckCircle2, XCircle,
  Loader2, List, FileText, RotateCcw, Copy,
} from 'lucide-react'
import { formatPythonOutput, type PythonOutputBlock } from '../python-output.ts'
import { ArticleText, copyArticleField } from '../ArticleText.tsx'
import { ContentPreview } from '../ContentPreview.tsx'
import { PythonEditor } from '../PythonEditor.tsx'
import { SiteId, type AiExtraction, type AiRuleRequest } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { DestructiveDialog, Card, Pagination, Badge, Button, Field, FilterBar, FilterField, Input, Select, Textarea, Th, Td, Empty, Modal, cx } from '../ui.tsx'
import {
  useStore, now, genListPy, DEFAULT_DETAIL_FIELDS, FIXED_DETAIL_FIELD_META,
  type Rule, type ListRule, type DetailRule, type DetailField,
} from '../store.tsx'

import { useManagementPage } from '../useManagementPage.ts'
import { genDetailPy } from '../detail-python.ts'
import { SiteListLayout } from '../SiteListLayout.tsx'

type Step = 'list' | 'detail'
type Init = { ruleId?: string; siteId: string; step: Step } | null

export default function Rules({ tab, setTab, t }: PropsLocale<'siteCrawler'> & { tab: number; setTab: (n: number) => void }) {
  const [init, setInit] = useState<Init>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [genKey, setGenKey] = useState(0)
  const open = (i: Init) => {
    setInit(i)
    setGenKey(k => k + 1)
    setEditorOpen(true)
  }
  return <>
    <RuleList t={t} onNew={siteId => open({ siteId, step: 'list' })} onEdit={r => open({ ruleId: r.id, siteId: r.siteId, step: r.type })} />
    <Modal open={editorOpen} onClose={() => setEditorOpen(false)} title={init?.ruleId ? '编辑采集规则' : '新增采集规则'} width={820}>
      <Generator key={genKey} t={t} init={init} onSaved={() => setEditorOpen(false)} />
    </Modal>
  </>
}

/* ---------------- Rule list ---------------- */
function RuleList({ onNew, onEdit, t }: PropsLocale<'siteCrawler'> & { onNew: (id: string) => void; onEdit: (r: Rule) => void }) {
  const { rules, deleteRule, sites, siteName, tasks, toastMsg } = useStore()
  const [selected, setSelected] = useState('')
  const site = sites.find(item => item.id === selected)
  const [del, setDel] = useState<Rule | null>(null)
  const results = useManagementPage('rules', rules, site?.id ?? '')
  const list = results.list

  return (
    <>
    <SiteListLayout sites={sites} selected={site?.id ?? ''} onSelect={id => { setSelected(id); results.pagination.onPageChange(1) }} t={t}>
      <div className="space-y-4">
      <FilterBar t={t} onQuery={() => results.query()} onReset={() => { results.setDraft(''); results.query('') }} actions={<Button variant="primary" onClick={() => onNew(site?.id ?? '')}><Plus className="size-3.5" /> 新建采集规则</Button>}>
        <FilterField label={t('name')}><Input value={results.draft} onChange={results.setDraft} placeholder={t('name')} /></FilterField>
      </FilterBar>
      <Card className="overflow-hidden">
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th>规则名称</Th><Th>类型</Th><Th>所属站点</Th><Th>规则摘要</Th><Th>{t('ruleVerification')}</Th><Th>更新时间</Th><Th className="crawler-table-actions bg-[#fafbfc] text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map(r => (
              <tr key={r.id} className="hover:bg-[#fafbfc]">
                <Td className="font-medium">{r.name}</Td>
                <Td>{r.type === 'list' ? <Badge tone="blue"><List className="size-3" /> 列表页</Badge> : <Badge tone="violet"><FileText className="size-3" /> 详情页</Badge>}</Td>
                <Td>{siteName(r.siteId)}</Td>
                <Td className="max-w-[260px] truncate font-mono text-[12px] text-[#5b5f66]">
                  {r.type === 'list' ? `${r.source.type === 'api' ? '接口分页' : r.source.type === 'address' ? '地址分页' : '点击分页'} · 标题和详情地址` : `${r.fields.length} 个字段 · ${r.fields.map(f => f.key).join(', ')}`}
                </Td>
                <Td>{r.tested ? <Badge tone="green" dot>通过</Badge> : <Badge tone="amber" dot>未测试</Badge>}</Td>
                <Td className="text-[12.5px] text-mute tabular-nums">{r.updatedAt}</Td>
                <Td className="crawler-table-actions bg-white text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" className="h-7 px-2" onClick={() => onEdit(r)}><Pencil className="size-3.5" /> 编辑</Button>
                    <Button variant="ghost" className="h-7 px-2 text-[#c93a32] hover:bg-[#fdf4f3]" onClick={() => setDel(r)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!list.length && <Empty text="暂无采集规则" action={<Button variant="primary" onClick={() => onNew(site?.id ?? '')}><Plus className="size-3.5" /> 新建采集规则</Button>} />}
        {results.error && <div role="alert">{results.error}</div>}
        <Pagination {...results.pagination} />
      </Card>
      </div>
    </SiteListLayout>
      <DestructiveDialog open={!!del} onClose={() => setDel(null)} title="删除规则" onConfirm={async () => { if (del && await deleteRule(del)) { setDel(null); toastMsg('规则已删除') } }}>
        <p>确定删除规则 <b>{del?.name}</b> 吗？
          {del && tasks.some(t => t.listRuleId === del.id || t.detailRuleId === del.id) && <span className="mt-2 block text-[12.5px] text-[#b36b00]">有采集任务正在引用该规则。</span>}
        </p>
      </DestructiveDialog>
    </>
  )
}

/* ---------------- Generator ---------------- */
type Run = { status: 'idle' | 'running' | 'ok' | 'fail'; lines: PythonOutputBlock[]; input?: string; ms?: number; exitCode?: number | null; signal?: string | null; timedOut?: boolean }
type StepState = {
  ai: 'idle' | 'generate' | 'repair' | 'test'; preview: unknown; error: string | null
  manualPython?: boolean; extraction?: AiExtraction; verifiedInput?: string; issue: string; repairOpen: boolean
  code: string | null; run: Run; panel: 'preview' | 'code' | 'run'
}
const freshStep = (): StepState => ({ ai: 'idle', issue: '', repairOpen: false, preview: null, error: null, code: null, run: { status: 'idle', lines: [] }, panel: 'preview' })

type ListForm = { id?: string; name: string; source: ListRule['source'] }
type DetailForm = { id?: string; name: string; sampleUrl: string; contentType?: DetailRule['contentType']; fields: DetailField[] }

const emptySource = (): ListRule['source'] => ({ type: 'address', url: '', titleRule: '', detailUrlRule: '' })

const listAiDraft = (source: ListRule['source']): AiRuleRequest['draft'] => source.type !== 'click'
  ? { kind: source.type, url: source.url.trim(), ...(source.firstPageUrl?.trim() ? { firstPageUrl: source.firstPageUrl.trim() } : {}) }
  : { kind: 'click', url: source.url.trim(), ...(source.firstPageUrl?.trim() ? { firstPageUrl: source.firstPageUrl.trim() } : {}), nextPageSelector: source.nextPageSelector?.trim() || 'a[rel="next"], .pagination .next a, .pagination a.next, a.next, a:has-text("下一页"), button:has-text("下一页")' }

function Generator({ init, onSaved, t }: PropsLocale<'siteCrawler'> & { init: Init; onSaved: () => void }) {
  const { sites, rules, saveRule, toastMsg, buildAiRule, runPythonRule } = useStore()
  const [siteId, setSiteId] = useState(init?.siteId ?? '')
  const [step, setStep] = useState<Step>(init?.step ?? 'list')
  const [lf, setLf] = useState<ListForm>({ name: '', source: emptySource() })
  const [df, setDf] = useState<DetailForm>({ name: '', sampleUrl: '', fields: DEFAULT_DETAIL_FIELDS.map(field => ({ ...field })) })
  const [st, setSt] = useState<Record<Step, StepState>>({ list: freshStep(), detail: freshStep() })
  const site = sites.find(s => s.id === siteId)
  const patch = (s: Step, p: Partial<StepState>) => setSt(o => ({ ...o, [s]: { ...o[s], ...p } }))

  // Load only the rule being edited. New list and detail rules remain independent.
  useEffect(() => {
    if (!siteId) return
    const s = sites.find(x => x.id === siteId)!
    const editing = init ? rules.find(r => r.id === init.ruleId) : undefined
    const lr = editing?.type === 'list' ? editing as ListRule : undefined
    const dr = editing?.type === 'detail' ? editing as DetailRule : undefined
    setLf(lr ? { id: lr.id, name: lr.name, source: structuredClone(lr.source) } : { id: editing?.id, name: `${s.name} 列表`, source: emptySource() })
    setDf(dr ? { id: dr.id, name: dr.name, sampleUrl: dr.sampleUrl, contentType: dr.contentType, fields: structuredClone(dr.fields) } : { id: editing?.id, name: `${s.name} 详情`, sampleUrl: '', fields: DEFAULT_DETAIL_FIELDS.map(f => ({ ...f })) })
    setSt({ list: { ...freshStep(), code: lr?.code ?? null, manualPython: lr?.manualPython, extraction: lr?.extraction, verifiedInput: lr?.extraction ? JSON.stringify(listAiDraft(lr.source)) : undefined, run: lr?.tested && !lr.extraction ? { status: 'ok', input: JSON.stringify(listAiDraft(lr.source)), lines: ['上次测试通过'] } : { status: 'idle', lines: [] } }, detail: { ...freshStep(), code: dr?.code ?? null, manualPython: dr?.manualPython, extraction: dr?.extraction, verifiedInput: dr?.extraction ? JSON.stringify({ kind: 'detail', url: dr.sampleUrl.trim(), contentType: dr.contentType }) : undefined, run: dr?.tested && !dr.extraction ? { status: 'ok', input: JSON.stringify({ kind: 'detail', url: dr.sampleUrl.trim(), contentType: dr.contentType }), lines: ['上次测试通过'] } : { status: 'idle', lines: [] } } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, init?.ruleId])

  const genCode = useMemo(() => (step === 'list' ? genListPy(lf, site?.name ?? '', site?.url ?? '') : genDetailPy(df)), [step, lf, df, site])
  const cur = st[step]
  const code = cur.code ?? ''

  const draft: AiRuleRequest['draft'] = step === 'list' ? listAiDraft(lf.source) : { kind: 'detail', url: df.sampleUrl.trim(), contentType: df.contentType }
  const draftKey = JSON.stringify(draft)
  const busy = Object.values(st).some(state => state.ai !== 'idle' || state.run.status === 'running')
  const isCurrent = !cur.extraction || cur.verifiedInput === draftKey
  const scriptPassed = cur.run.status === 'ok' && (!cur.manualPython || cur.run.input === draftKey)

  const buildRule = async (action: AiRuleRequest['action']) => {
    const s = step
    if (busy) return
    if (!draft.url || ((draft.kind === 'api' || draft.kind === 'address') && !draft.url.includes('{page}'))) {
      patch(s, { error: draft.kind === 'api' || draft.kind === 'address' ? '请填写包含 {page} 的分页地址' : '请填写样例地址' })
      return
    }
    patch(s, { ai: action, error: null, panel: 'preview' })
    const result = await buildAiRule({
      action, siteId: SiteId(siteId), draft,
      ...(cur.extraction ? { extraction: cur.extraction } : {}),
      ...(action === 'repair' && !cur.extraction && code ? { previousCode: code.slice(0, 12000) } : {}),
      ...(cur.issue.trim() && action === 'repair' ? { issue: cur.issue.trim() } : {}),
      ...(action === 'repair' && (cur.error || cur.run.status === 'fail') ? { diagnostic: (cur.error ?? cur.run.lines.join('\n')).slice(0, 2000) } : {}),
    })
    if (!result.ok) {
      patch(s, { ai: 'idle', error: result.message, repairOpen: true })
      return
    }
    const { extraction, code, preview, nextPageSelector } = result.value
    const verifiedDraft = draft.kind === 'click' && nextPageSelector ? { ...draft, nextPageSelector } : draft
    if (draft.kind === 'click' && nextPageSelector) setLf(form => ({ ...form, source: { ...form.source, nextPageSelector } }))
    patch(s, { ai: 'idle', manualPython: false, extraction, code, preview, verifiedInput: JSON.stringify(verifiedDraft), repairOpen: false, run: { status: 'idle', lines: [] } })
    toastMsg(action === 'repair' ? 'AI 已修复草稿，样本验证通过' : '样本验证通过')
  }

  const runPy = async () => {
    const s = step
    const c = code
    const arg = s === 'list' ? '1' : df.sampleUrl
    const usesSamples = cur.manualPython || cur.extraction || (s === 'detail' && c === genCode)
    const command = usesSamples ? '$ python3 · 样本测试' : `$ python3 - ${arg}`
    patch(s, { panel: 'run', run: { status: 'running', lines: [command] } })
    const result = await runPythonRule(c, s, arg, usesSamples ? { siteId: SiteId(siteId), draft } : undefined)
    if (!result.ok) {
      patch(s, { run: { status: 'fail', lines: [command, result.message] } })
      return
    }
    const value = result.value
    const lines: PythonOutputBlock[] = [command, ...formatPythonOutput(value.stdout, Boolean(usesSamples && s === 'list'), s === 'detail')]
    if (value.stderr) lines.push(...value.stderr.replace(/\n$/, '').split('\n'))
    if (value.stdoutTruncated) lines.push('[stdout 输出超过上限，已截断]')
    if (value.stderrTruncated) lines.push('[stderr 输出超过上限，已截断]')
    if (value.timedOut) lines.push('[运行超过 30 秒，已终止]')
    if (value.signal) lines.push(`[终止信号 ${value.signal}]`)
    if (value.validationError) lines.push(value.validationError)
    const ok = !value.validationError && !value.stdoutTruncated && !value.timedOut && value.signal === null && value.exitCode === 0
    patch(s, { run: { status: ok ? 'ok' : 'fail', input: draftKey, lines, ms: value.durationMs, exitCode: value.exitCode, signal: value.signal, timedOut: value.timedOut } })
  }

  const save = async () => {
    if (!siteId || busy) return
    if (!isCurrent) return toastMsg('配置已修改，请重新验证后再保存', 'error')
    if (cur.manualPython && !scriptPassed) return toastMsg('请先运行并通过 Python 测试', 'error')
    const tested = scriptPassed
    const customCode = cur.code ?? undefined
    if (step === 'list') {
      if ((draft.kind === 'address' || draft.kind === 'click') && !cur.extraction && !cur.manualPython) return toastMsg('请先测试抓取', 'error')
      if (!lf.name.trim()) return toastMsg('请填写规则名称', 'error')
      const id = lf.id ?? crypto.randomUUID()
      const r: ListRule = { id, siteId, type: 'list', name: lf.name, source: draft.kind === 'click' ? { ...lf.source, url: draft.url, nextPageSelector: draft.nextPageSelector } : { ...lf.source, url: draft.url }, tested, updatedAt: now(), code: customCode, extraction: cur.extraction, manualPython: cur.manualPython }
      if (!await saveRule(r)) return
      setLf(f => ({ ...f, id }))
    } else {
      if (!df.name.trim()) return toastMsg('请填写规则名称', 'error')
      const id = df.id ?? crypto.randomUUID()
      if (!df.contentType) return toastMsg('请选择内容类型', 'error')
      const r: DetailRule = { id, siteId, type: 'detail', name: df.name, sampleUrl: draft.url, contentType: df.contentType, fields: df.fields, tested, updatedAt: now(), code: customCode, extraction: cur.extraction, manualPython: cur.manualPython }
      if (!await saveRule(r)) return
      setDf(f => ({ ...f, id }))
    }
    toastMsg(`${step === 'list' ? '列表页' : '详情页'}规则已保存${tested ? '' : '（Python 未测试通过）'}`)
    onSaved()
  }

  return (
    <div className="space-y-5">
      <fieldset disabled={busy} className="grid grid-cols-2 gap-4">
        <Field label="采集站点" required>
          <Select value={siteId} disabled={busy} onChange={setSiteId} placeholder="请选择站点" options={sites.map(s => ({ value: s.id, label: s.name }))} />
        </Field>
        <Field label="规则类型" required>
          <Select value={step} disabled={busy} onChange={value => setStep(value as Step)} options={[{ value: 'list', label: '列表页' }, { value: 'detail', label: '详情页' }]} />
        </Field>
      </fieldset>

      {!siteId ? <Empty text="请先选择采集站点" /> : (
        <>
          <fieldset disabled={busy} className="space-y-4 rounded-xl border border-line p-4">
            {step === 'list' ? (
              <>
                <Field label="规则名称" required><Input value={lf.name} onChange={v => setLf({ ...lf, name: v })} /></Field>
                <Field label="分页方式" required><Select value={lf.source.type} disabled={busy} onChange={type => setLf({ ...lf, source: { ...lf.source, type: type as ListRule['source']['type'] } })} options={[{ value: 'address', label: t('aiRuleAddressPagination') }, { value: 'api', label: '接口分页' }, { value: 'click', label: '点击分页' }]} /></Field>
                <Field label={lf.source.type === 'api' ? '接口地址' : '列表地址'} required hint={lf.source.type !== 'click' ? <>使用 <code className="font-mono">{'{page}'}</code> 作为页码占位符</> : t('aiRuleClickUrlHint')}><Input value={lf.source.url} onChange={url => setLf({ ...lf, source: { ...lf.source, url } })} mono placeholder={lf.source.type === 'click' ? 'https://example.com/list/1/' : 'https://example.com/list/{page}/'} /></Field>
                {<Field label={t('firstPageUrl')} hint={t('firstPageHint')}><Input value={lf.source.firstPageUrl ?? ''} onChange={firstPageUrl => setLf({ ...lf, source: { ...lf.source, firstPageUrl } })} mono /></Field>}
                {lf.source.type === 'click' && <Field label={t('aiRuleNextButton')} hint={t('aiRuleNextHint')}>
                  <Input value={lf.source.nextPageSelector ?? ''} onChange={nextPageSelector => setLf({ ...lf, source: { ...lf.source, nextPageSelector } })} placeholder={t('aiRuleAuto')} mono />
                </Field>}
              </>
            ) : (
              <>
                <Field label="规则名称" required><Input value={df.name} onChange={v => setDf({ ...df, name: v })} /></Field>
                <Field label="内容类型" required><Select value={df.contentType ?? ''} disabled={busy} placeholder="请选择内容类型" onChange={contentType => setDf({ ...df, contentType })} options={[{ value: 'software', label: '软件' }, { value: 'game', label: '游戏' }]} /></Field>
                <Field label="样例详情页 URL" required>
                  <Input value={df.sampleUrl} onChange={v => setDf({ ...df, sampleUrl: v })} mono placeholder={`${site?.url}/app/xxx`} />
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
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => buildRule('generate')} disabled={busy}>
                {cur.ai === 'generate' ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />} {t('aiRuleGrab')}
              </Button>
              <Button variant="outline" onClick={() => patch(step, { repairOpen: !cur.repairOpen })} disabled={busy}>{t('aiRuleDescribe')}</Button>
            </div>
            {cur.repairOpen && <div className="space-y-2 rounded-lg border border-line p-3">
              <Field label={t('aiRuleIssue')}>
                <Textarea value={cur.issue} onChange={issue => patch(step, { issue })} maxLength={2000} rows={3}
                  placeholder={step === 'list' ? t('aiRuleListIssue') : t('aiRuleDetailIssue')} />
              </Field>
              <Button variant="primary" onClick={() => buildRule('repair')} disabled={busy || (!cur.issue.trim() && !cur.error && cur.run.status !== 'fail')}>
                {cur.ai === 'repair' && <Loader2 className="size-3.5 animate-spin" />} {t('aiRuleRepair')}
              </Button>
            </div>}
          </fieldset>

          <div className="overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between border-b border-line px-3">
              <div className="flex">
                {([['preview', Table2, '抓取预览'], ['code', Code2, t('aiRulePythonTest')], ['run', Terminal, t('aiRulePythonOutput')]] as const).map(([k, I, l]) => (
                  <button key={k} onClick={() => patch(step, { panel: k })} className={cx('relative flex items-center gap-1.5 px-3 py-3 text-[13px]', cur.panel === k ? 'text-brand' : 'text-[#5b5f66] hover:text-ink')}>
                    <I className="size-3.5" /> {l}
                    {k === 'run' && scriptPassed && <span className="size-1.5 rounded-full bg-[#22a35a]" />}
                    {k === 'run' && cur.run.status === 'fail' && <span className="size-1.5 rounded-full bg-[#c93a32]" />}
                    {cur.panel === k && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                {cur.panel === 'code' && cur.code !== null && !cur.extraction && !cur.manualPython && <Button variant="ghost" onClick={() => patch(step, { code: genCode, run: { status: 'idle', lines: [] } })}><RotateCcw className="size-3.5" /> 按规则重新生成</Button>}
                {cur.panel === 'code' && code && <Button variant="ghost" onClick={() => { navigator.clipboard?.writeText(code); toastMsg('已复制代码') }}><Copy className="size-3.5" /></Button>}
                {cur.panel !== 'preview' && <Button variant="outline" onClick={runPy} disabled={!code.trim() || busy || !isCurrent}>{cur.run.status === 'running' ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} {t('aiRuleRunPython')}</Button>}
              </div>
            </div>

            <div className="min-h-[460px]">
              {cur.panel === 'preview' && <Preview step={step} state={cur} pageUrl={df.sampleUrl.trim()} t={t} />}
              {cur.panel === 'code' && (
                <div>
                  <p className="border-b border-line px-4 py-2 text-[13px] text-mute">
                    {t(step === 'list' ? 'aiRulePythonListHelp' : 'aiRulePythonDetailHelp')}
                  </p>
                  <PythonEditor key={`${siteId}:${step}`} label={t('aiRulePythonTest')} value={code} readOnly={busy} onChange={value => patch(step, {
                    code: value, manualPython: true, extraction: undefined, verifiedInput: undefined, preview: null, run: { status: 'idle', lines: [] },
                  })} />
                </div>
              )}
              {cur.panel === 'run' && (
                <div className="flex h-[460px] flex-col">
                  <div className="scroll-thin min-h-0 flex-1 overflow-auto bg-[#1e2127] p-4 font-mono text-[12px] leading-[1.7]">
                    {cur.run.lines.length ? cur.run.lines.map((l, i) => (
                      typeof l === 'string' ? <div key={i} className={cx('whitespace-pre', l.startsWith('$') ? 'text-[#8ea2ff]' : /Error|Traceback|File "/.test(l) ? 'text-[#ff8a80]' : l.startsWith('[') ? 'text-[#9aa3ae]' : 'text-[#e6e8eb]')}>{l}</div>
                        : <div key={i} className="whitespace-pre-wrap text-[#e6e8eb]">{l.parts.map((part, index) => typeof part === 'string' ? part : <ContentPreview key={index} html={part.html} pageUrl={df.sampleUrl.trim()} t={t} />)}</div>
                    )) : <div className="text-[#6b7078]">点击「运行 Python」在沙箱中执行脚本</div>}
                    {cur.run.status === 'running' && <Loader2 className="mt-1 size-3.5 animate-spin text-[#8ea2ff]" />}
                  </div>
                  {(cur.run.status === 'ok' || cur.run.status === 'fail') && cur.run.ms !== undefined && (
                    <div className={cx('flex shrink-0 flex-wrap items-center gap-2 px-4 py-2.5 text-[12.5px]', cur.run.status === 'ok' ? 'bg-[#f6fbf8] text-[#1a8a4a]' : 'bg-[#fdf4f3] text-[#c93a32]')}>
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
            <Button variant="primary" onClick={save} disabled={busy || !isCurrent || (cur.manualPython && !scriptPassed)}><Save className="size-3.5" /> 保存规则</Button>
          </div>
        </>
      )}
    </div>
  )
}

function Preview({ step, state, pageUrl, t }: PropsLocale<'siteCrawler'> & { step: Step; state: StepState; pageUrl: string }) {
  if (state.ai !== 'idle') return <div className="flex h-[460px] flex-col items-center justify-center gap-2 text-[13px] text-mute"><Loader2 className="size-5 animate-spin text-brand" /> {state.ai === 'generate' ? t('aiRuleGenerating') : state.ai === 'repair' ? t('aiRuleRepairing') : t('aiRuleTesting')}</div>
  if (!state.preview) return <div className="flex h-[460px] items-center justify-center text-[13px] text-mute">配置规则后点击“测试抓取”查看结果</div>
  if (step === 'list') {
    const rows = state.preview as { title: string; url: string; page?: number }[]
    return (
      <div>
        <div className="flex items-center gap-2 px-5 py-3 text-[12.5px] text-[#1a8a4a]"><CheckCircle2 className="size-3.5" /> 展示 {rows.length} 条样本结果</div>
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-y border-line bg-[#fafbfc]"><tr><Th>{rows.some(row => row.page) ? '页码' : '#'}</Th><Th>标题</Th><Th>详情页地址</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}><Td className="text-mute">{r.page ?? i + 1}</Td><Td>{r.title}</Td><Td className="font-mono text-[12px] text-brand">{r.url}</Td></tr>
            ))}
          </tbody>
        </table></div>
      </div>
    )
  }
  const obj = state.preview as Record<string, string | string[]>
  return (
    <div>
      <div className="flex items-center gap-2 px-5 py-3 text-[12.5px] text-[#1a8a4a]"><CheckCircle2 className="size-3.5" /> 成功抽取 {Object.values(obj).filter(Boolean).length} 个字段</div>
      <div className="divide-y divide-line border-t border-line">
        {Object.entries(obj).map(([k, v]) => {
          const copyField = copyArticleField(k)
          return (
            <div key={k} className="grid grid-cols-[150px_1fr] gap-3 px-5 py-2.5">
              <code className="font-mono text-[12px] text-[#4b4f56]">{k}</code>
              <div className="min-w-0 text-[12.5px] break-all text-ink">
                {Array.isArray(v) ? <div className="flex flex-wrap gap-1.5">{v.map(x => <Badge key={x}>{x}</Badge>)}</div>
                  : k === 'content' && typeof v === 'string' && v.trim() ? <ContentPreview html={v} pageUrl={pageUrl} t={t} />
                  : copyField && typeof v === 'string' ? <ArticleText value={v} copyField={copyField} t={t} /> : v}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
