// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useId, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import { defaultTaskMaxSizeMb } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Plus, Pencil, Pause, Play, Trash2, Loader2, CheckCircle2, Clock, XCircle, CirclePause, List, FileText, Stamp, AlertTriangle, FolderOpen, Eye, Eraser, RotateCcw } from 'lucide-react'
import { DestructiveDialog, Card, Pagination, Badge, Button, Progress, Field, FilterBar, FilterField, Input, Select, Toggle, Modal, Th, Td, Empty, cx } from '../ui.tsx'
import { useManagementPage } from '../useManagementPage.ts'
import { SiteListLayout } from '../SiteListLayout.tsx'
import { TaskDetails } from '../TaskDetails.tsx'
import { useStore, now, WM_LABEL, type Task, type TaskStatus } from '../store.tsx'

const ST: Record<TaskStatus, { l: string; tone: 'gray' | 'blue' | 'green' | 'red' | 'amber'; i: typeof Clock }> = {
  pending: { l: '待执行', tone: 'gray', i: Clock },
  running: { l: '运行中', tone: 'blue', i: Loader2 },
  pausing: { l: '正在暂停', tone: 'amber', i: Loader2 },
  cancelling: { l: '正在取消', tone: 'amber', i: Loader2 },
  cancelled: { l: '已取消', tone: 'gray', i: XCircle },
  paused: { l: '已暂停', tone: 'amber', i: CirclePause },
  failed: { l: '失败', tone: 'red', i: XCircle },
  partial: { l: '部分成功', tone: 'amber', i: AlertTriangle },
  done: { l: '成功', tone: 'green', i: CheckCircle2 },
}

const filterStatuses = ['pending', 'running', 'paused', 'failed', 'partial', 'done'] as const

type Form = { name: string; siteId: string; startPage: string; endPage: string; listRuleId: string; detailRuleId: string; storageRoot: string; watermark: boolean; limitSize: boolean; maxSizeMb: string; matchYyb: boolean }
const blank: Form = { name: '', siteId: '', startPage: '1', endPage: '10', listRuleId: '', detailRuleId: '', storageRoot: '', watermark: true, limitSize: true, maxSizeMb: String(defaultTaskMaxSizeMb), matchYyb: false }

export default function Tasks({ t: translate }: PropsLocale<'siteCrawler'>) {
  const { crawler, tasks, taskStats, saveTask, deleteTask, startTask, pauseTask, sites, rules, siteName, toastMsg, pickDirectory, clearTaskArticles } = useStore()
  const [selected, setSelected] = useState('')
  const selectedSite = sites.find(item => item.id === selected)
  const siteTasks = selectedSite ? tasks.filter(task => task.siteId === selectedSite.id) : tasks
  const statusId = useId()
  const [filter, setFilter] = useState<TaskStatus | 'all'>('all')
  const [statusDraft, setStatusDraft] = useState<TaskStatus | 'all'>('all')
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(blank)
  const [del, setDel] = useState<Task | null>(null)
  const [editing, setEditing] = useState<Task | null>(null)
  const [detailTask, setDetailTask] = useState<Task | null>(null)
  const [clearTask, setClearTask] = useState<Task | null>(null)
  const [clearFiles, setClearFiles] = useState(false)
  const [retryingTasks, setRetryingTasks] = useState<ReadonlySet<Task['id']>>(() => new Set())

  const site = sites.find(s => s.id === f.siteId)
  const [options, setOptions] = useState([])
  useEffect(() => {
    if (!open || !f.siteId) return
    let active = true
    setOptions([])
    void crawler.listRulesPage(1, Number.MAX_SAFE_INTEGER, f.siteId).then(response => {
      if (!active) return
      if (!response.ok) { toastMsg(response.error.message, 'error'); return }
      const available = response.value.items.filter(({ activeRevision }) => activeRevision?.testedAt && activeRevision.pythonCode).map(({ rule, activeRevision }) => ({
        id: rule.id, name: rule.name, siteId: rule.siteId, type: activeRevision.rule.list.itemSelector === '__detail_rule__' ? 'detail' : 'list',
      }))
      setOptions(available)
      setF(current => ({ ...current, listRuleId: current.listRuleId || available.find(r => r.type === 'list')?.id || '',
        detailRuleId: current.detailRuleId || available.find(r => r.type === 'detail')?.id || '' }))
    })
    return () => { active = false }
  }, [crawler, f.siteId, open])
  const listRules = options.filter(r => r.siteId === f.siteId && r.type === 'list')
  const detailRules = options.filter(r => r.siteId === f.siteId && r.type === 'detail')
  const ruleName = (id: string) => rules.find(r => r.id === id)?.name ?? '已删除'
  const siteDefaults = (id: string) => ({ siteId: id, listRuleId: '', detailRuleId: '', watermark: !!sites.find(s => s.id === id)?.watermark })

  const sp = Number(f.startPage), ep = Number(f.endPage)
  const pageErr = !Number.isInteger(sp) || !Number.isInteger(ep) || sp < 1 || ep < sp ? '页码需为正整数，且结束页码 ≥ 开始页码' : ''
  const maxSizeMb = Number(f.maxSizeMb)
  const validSize = !f.limitSize || (Number.isFinite(maxSizeMb) && maxSizeMb > 0)
  const valid = f.siteId && validSize && !pageErr && f.listRuleId && f.detailRuleId

  const resetQuery = () => {
    results.setDraft('')
    results.query('')
    setFilter('all')
    setStatusDraft('all')
  }

  const create = async () => {
    if (!valid) return
    const t: Task = {
      id: editing?.id ?? crypto.randomUUID(), revision: editing?.revision ?? 0, name: f.name.trim() || `${site!.name} 第 ${sp}-${ep} 页`, siteId: f.siteId, startPage: sp, endPage: ep,
      watermark: f.watermark, listRuleId: f.listRuleId, detailRuleId: f.detailRuleId, status: 'pending', collected: 0, total: (ep - sp + 1) * 24, retries: 0, createdAt: now(),
      storageRoot: f.storageRoot, maxSizeMb: f.limitSize ? maxSizeMb : null, matchYyb: f.matchYyb,
    }
    if (!await saveTask(t)) return
    setOpen(false)
    setEditing(null)
    resetQuery()
    toastMsg(editing ? translate('taskChangesSaved') : '任务已创建，状态：待执行')
  }

  const closeClear = () => {
    setClearTask(null)
    setClearFiles(false)
  }

  const retryTask = async (task: Task) => {
    if (retryingTasks.has(task.id)) return
    setRetryingTasks(current => new Set(current).add(task.id))
    try {
      if (await startTask(task)) toastMsg(translate('taskRetryStarted'))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      toastMsg(translate('taskRetryFailed', { message }), 'error')
    } finally {
      setRetryingTasks(current => {
        const next = new Set(current)
        next.delete(task.id)
        return next
      })
    }
  }

  const results = useManagementPage('tasks', tasks, selectedSite?.id ?? '', filter)
  const statusOptions = [
    { value: 'all', label: `${translate('taskDetailsAll')} (${results.counts.all ?? 0})` },
    ...filterStatuses.map(status => ({
      value: status,
      label: `${ST[status].l} (${results.counts[status] ?? 0})`,
    })),
  ]

  const list = results.list
  const currentDetail = detailTask ? tasks.find(task => task.id === detailTask.id) ?? detailTask : null

  return (
    <>
    <SiteListLayout sites={sites} selected={selectedSite?.id ?? ''} onSelect={id => { setSelected(id); results.pagination.onPageChange(1) }} t={translate}>
      <div className="space-y-4">
      <FilterBar t={translate} onQuery={() => { setFilter(statusDraft); results.query() }} onReset={resetQuery}
        actions={<Button variant="primary" onClick={() => { setEditing(null); setF(selectedSite ? { ...blank, ...siteDefaults(selectedSite.id) } : blank); setOpen(true) }}><Plus className="size-3.5" /> 新建采集任务</Button>}>
        <FilterField label={translate('taskListStatus')} htmlFor={statusId} className="w-56">
          <Select id={statusId} value={statusDraft} onChange={value => setStatusDraft(value as TaskStatus | 'all')} options={statusOptions} />
        </FilterField>
        <FilterField label={translate('name')}><Input value={results.draft} onChange={results.setDraft} placeholder={translate('name')} /></FilterField>
      </FilterBar>

      <Card className="overflow-hidden">
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th>任务</Th><Th>采集规则</Th><Th>页码</Th><Th>水印</Th><Th>状态</Th><Th className="w-[180px]">进度</Th><Th className="crawler-table-actions bg-[#fafbfc] text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((t) => {
              const S = ST[t.status]
              const { collected: contentDone = 0, failedContent: contentFailed = 0, imagesDone = 0, imagesFailed = 0, imagesPending = 0, imageError } = taskStats[t.id] ?? {}
              const imagesTotal = imagesDone + imagesFailed + imagesPending
              const imageStatus = t.status === 'done' || (t.status === 'running' && t.total > 0 && t.collected >= t.total)
                ? imagesPending ? translate('taskImagesPending') : imagesFailed ? translate('taskImagesFailed') : null
                : null
              const taskActive = t.status === 'running' || t.status === 'pausing' || t.status === 'cancelling'
              const retrying = retryingTasks.has(t.id)
              const taskBusy = taskActive || retrying
              const pct = t.total > 0 ? Math.round((t.collected / t.total) * 100) : 0
              return (
                <tr key={t.id} className="align-top hover:bg-[#fafbfc]">
                  <Td>
                    <div className="font-medium">{t.name}</div>
                    <div className="mt-0.5 text-[12px] text-mute">{siteName(t.siteId)}</div>
                    <div className="mt-0.5 text-[11.5px] text-mute tabular-nums">创建于 {t.createdAt}</div>
                  </Td>
                  <Td>
                    <div className="space-y-1 text-[12.5px] text-[#4b4f56]">
                      <div className="flex items-center gap-1.5"><List className="size-3 text-brand" />{ruleName(t.listRuleId)}</div>
                      <div className="flex items-center gap-1.5"><FileText className="size-3 text-[#6b46d6]" />{ruleName(t.detailRuleId)}</div>
                    </div>
                  </Td>
                  <Td className="tabular-nums text-[#4b4f56]">{t.startPage} – {t.endPage}</Td>
                  <Td>{t.watermark ? <Badge tone="blue"><Stamp className="size-3" /> 是</Badge> : <span className="text-[12.5px] text-mute">否</span>}</Td>
                  <Td>
                    <Badge tone={S.tone}><S.i className={cx('size-3', taskActive && 'animate-spin')} /> {imageStatus ?? S.l}</Badge>
                    {t.status === 'failed' && t.error && <div className="mt-1.5 flex max-w-[200px] items-start gap-1 text-[11.5px] leading-snug text-[#c93a32]"><AlertTriangle className="mt-px size-3 shrink-0" />{t.error}</div>}
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Progress value={pct} tone={t.status === 'done' ? 'green' : t.status === 'failed' || t.status === 'partial' || t.status === 'paused' ? 'amber' : 'brand'} />
                      <span className="w-9 text-right text-[12px] text-mute tabular-nums">{pct}%</span>
                    </div>
                    <div className="mt-1 text-[11.5px] text-mute tabular-nums">{translate('taskProcessed', { count: t.collected, total: t.total })}{t.skipped > 0 && <> · {translate('taskSkipped', { count: t.skipped })}</>}</div>
                    <div className="mt-1 text-[11.5px] text-mute tabular-nums">{translate('taskBodyDone', { count: contentDone })}{contentFailed > 0 && <span className="text-[#c93a32]"> · {translate('taskBodyFailed', { count: contentFailed })}</span>}</div>
                    {imagesTotal > 0 && <div className="mt-1 text-[11.5px] text-mute">{translate('taskImageProgress', { count: imagesDone, total: imagesTotal })}{imagesFailed > 0 && <span title={imageError}> · {translate('taskImageFailed', { count: imagesFailed })}</span>}</div>}
                  </Td>
                  <Td className="crawler-table-actions bg-white text-right">
                    <div className="flex justify-end gap-1">
                      {t.status === 'pending' && <Button variant="outline" className="h-7 px-2.5" onClick={async () => { if (await startTask(t)) toastMsg('任务已开始') }}><Play className="size-3.5" /> 开始</Button>}
                      {t.status === 'running' && <Button variant="outline" className="h-7 px-2.5" onClick={() => pauseTask(t)}><Pause className="size-3.5" /> 暂停</Button>}
                      {t.status === 'paused' && <Button variant="outline" className="h-7 px-2.5" onClick={() => startTask(t)}><Play className="size-3.5" /> 继续</Button>}
                      {(t.status === 'failed' || t.status === 'partial') && <Button variant="outline" className="h-7 px-2.5" disabled={retrying} onClick={() => void retryTask(t)}>
                        {retrying ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RotateCcw className="size-3.5" aria-hidden="true" />} {translate('taskRetry')}
                      </Button>}
                      {!taskBusy && <Button variant="ghost" className="h-7 w-7 px-0" title="编辑任务" onClick={() => { setEditing(t); setF({ name: t.name, siteId: t.siteId, startPage: String(t.startPage), endPage: String(t.endPage), listRuleId: t.listRuleId, detailRuleId: t.detailRuleId, storageRoot: t.storageRoot, watermark: t.watermark, limitSize: t.maxSizeMb != null, maxSizeMb: String(t.maxSizeMb ?? defaultTaskMaxSizeMb), matchYyb: !!t.matchYyb }); setOpen(true) }}><Pencil className="size-3.5" /></Button>}
                      <Button variant="ghost" className="h-7 w-7 px-0 text-[#c93a32] hover:bg-[#fdf4f3]" title="删除任务" disabled={taskBusy} onClick={() => setDel(t)}><Trash2 className="size-3.5" /></Button>
                      <span className="mx-0.5 h-5 w-px self-center bg-line" />
                      <Button variant="ghost" className="h-7 px-2" onClick={() => setDetailTask(t)}><Eye className="size-3.5" /> 详情</Button>
                      <Button variant="ghost" className="h-7 px-2 text-[#c17600]" disabled={taskBusy} onClick={() => { setClearFiles(false); setClearTask(t) }}><Eraser className="size-3.5" /> 清空</Button>
                    </div>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
        {!list.length && <Empty text="没有符合条件的任务" />}
        {results.error && <div role="alert">{results.error}</div>}
        <Pagination {...results.pagination} />
      </Card>
      </div>

    </SiteListLayout>
      <Modal open={open} onClose={() => { setOpen(false); setEditing(null) }} title={editing ? '编辑采集任务' : '新建采集任务'} width={600}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>取消</Button><Button variant="primary" disabled={!valid} onClick={create}><Plus className="size-3.5" /> {editing ? translate('save') : '新增任务'}</Button></>}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="采集站点" required><Select value={f.siteId} onChange={id => setF({ ...f, ...siteDefaults(id) })} placeholder="请选择站点" options={sites.map(s => ({ value: s.id, label: s.name }))} /></Field>
            <Field label="任务名称" hint="留空自动生成"><Input value={f.name} onChange={v => setF({ ...f, name: v })} placeholder={site ? `${site.name} 第 ${f.startPage}-${f.endPage} 页` : ''} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="开始页码" required><Input type="number" value={f.startPage} onChange={v => setF({ ...f, startPage: v })} /></Field>
            <Field label="结束页码" required><Input type="number" value={f.endPage} onChange={v => setF({ ...f, endPage: v })} /></Field>
          </div>
          {pageErr && <div className="-mt-2 text-[12px] text-[#c93a32]">{pageErr}</div>}

          <Field label="采集存放地点" hint="不选择时使用插件默认资源目录；图片会按站点和日期自动分目录">
            <div className="flex gap-2">
              <Input value={f.storageRoot} onChange={v => setF({ ...f, storageRoot: v })} placeholder="默认资源目录" />
              <Button variant="outline" className="shrink-0" onClick={async () => {
                try {
                  const path = await pickDirectory()
                  if (path) setF({ ...f, storageRoot: path })
                } catch (error) {
                  toastMsg(error instanceof Error ? error.message : '本地目录选择失败', 'error')
                }
              }}><FolderOpen className="size-3.5" /> 选择目录</Button>
            </div>
          </Field>

          <div className="rounded-xl border border-line bg-[#fafbfc] p-4">
            <div className="mb-3 flex items-center justify-between text-[12px] font-medium text-[#4b4f56]">
              采集规则 <span className="font-normal text-mute">{f.siteId ? '已按站点自动带出，可修改' : '选择站点后自动带出'}</span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="列表页规则" required>
                <Select value={f.listRuleId} onChange={v => setF({ ...f, listRuleId: v })} placeholder={f.siteId && !listRules.length ? '暂无测试通过的列表规则' : '请选择'} options={listRules.map(r => ({ value: r.id, label: r.name }))} />
              </Field>
              <Field label="详情页规则" required>
                <Select value={f.detailRuleId} onChange={v => setF({ ...f, detailRuleId: v })} placeholder={f.siteId && !detailRules.length ? '暂无测试通过的详情规则' : '请选择'} options={detailRules.map(r => ({ value: r.id, label: r.name }))} />
              </Field>
            </div>
            {f.siteId && (!listRules.length || !detailRules.length) && <div className="mt-2.5 text-[12px] text-[#b36b00]">请先在“采集规则”中完成测试并保存列表规则和详情规则</div>}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
            <div className="flex items-center gap-3">
              {site?.watermark ? <img src={site.watermark} className="h-7 w-20 rounded bg-[repeating-conic-gradient(#f0f1f3_0_25%,#fff_0_50%)] bg-[length:10px_10px] object-contain" /> : <span className="flex h-7 w-20 items-center justify-center rounded border border-dashed border-line text-[11px] text-mute">无水印</span>}
              <div>
                <div className="text-[13.5px]">图片打水印</div>
                <div className="text-[12px] text-mute">{!f.siteId ? '使用站点配置的水印图' : site?.watermark ? `位置：${WM_LABEL[site.wmPos]}` : '该站点未配置水印图，无法开启'}</div>
              </div>
            </div>
            <Toggle on={f.watermark && !!site?.watermark} onChange={v => site?.watermark && setF({ ...f, watermark: v })} />
          </div>
          <div className="rounded-xl border border-line px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div><div className="text-[13.5px]">{translate('taskSizeFilter')}</div>
                <div className="text-[12px] text-mute">{translate('taskSizeHint')}</div></div>
              <Switch label={translate('taskSizeFilter')} checked={f.limitSize} onChange={limitSize => setF({ ...f, limitSize })} />
            </div>
            {f.limitSize && <div className="mt-3"><Field label={translate('taskSizeLimit')} required>
              <Input type="number" step="any" value={f.maxSizeMb} onChange={maxSizeMb => setF({ ...f, maxSizeMb })} />
            </Field>{!validSize && <div role="alert" className="mt-1 text-[12px] text-[#c93a32]">{translate('taskInvalidSize')}</div>}</div>}
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
            <div><div className="text-[13.5px]">{translate('taskMatchYyb')}</div>
              <div className="text-[12px] text-mute">{translate('taskMatchYybHint')}</div></div>
            <Switch label={translate('taskMatchYyb')} checked={f.matchYyb} onChange={matchYyb => setF({ ...f, matchYyb })} />
          </div>
        </div>
      </Modal>

      <DestructiveDialog open={!!del} onClose={() => setDel(null)} title="删除任务" onConfirm={async () => { if (del && await deleteTask(del)) { setDel(null); toastMsg('任务已删除') } }}>
        <p>确定删除任务 <b>{del?.name}</b> 吗？已采集的资源不会被删除。</p>
      </DestructiveDialog>

      <Modal open={!!currentDetail} onClose={() => setDetailTask(null)} title={translate('taskDetails')} closeLabel={translate('taskDetailsCloseDialog')} width={1280}
        footer={<Button variant="outline" onClick={() => setDetailTask(null)}>{translate('taskDetailsClose')}</Button>}>
        {currentDetail && <TaskDetails key={currentDetail.id} task={currentDetail}
          status={<Badge tone={ST[currentDetail.status].tone}>{ST[currentDetail.status].l}</Badge>}
          siteName={siteName(currentDetail.siteId)} listRuleName={ruleName(currentDetail.listRuleId)}
          detailRuleName={ruleName(currentDetail.detailRuleId)} t={translate} />}
      </Modal>

      <DestructiveDialog open={!!clearTask} onClose={closeClear} title="清空任务采集数据" onConfirm={async () => { if (clearTask && await clearTaskArticles(clearTask.id, clearFiles)) closeClear() }} confirmLabel="确认清空">
        <p>确定清空任务 <b>{clearTask?.name}</b> 的全部采集数据吗？</p>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-[#fafbfc] px-3 py-2.5">
          <input type="checkbox" checked={clearFiles} onChange={event => setClearFiles(event.target.checked)} className="size-4 accent-[#c93a32]" />
          <span>同时删除本地已下载的图片文件</span>
        </label>
        <p className="text-[12px] text-mute">不勾选时只清空采集记录，磁盘中的文件会保留。</p>
      </DestructiveDialog>
    </>
  )
}
