// @ts-nocheck — preserved from the user-supplied Figma export and connected to the real Host API.
import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Eye, Loader2, Play, Plus, Trash2, XCircle } from 'lucide-react'
import { SyncTaskId, type MysqlCategory, type SyncLogPage, type SyncTaskRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { useDestructiveAction, Badge, Button, Card, CardHead, Empty, Field, FilterBar, FilterField, Modal, Pagination, Select, Th, Td } from '../ui.tsx'
import { useStore } from '../store.tsx'

const PAGE_SIZE = 10
const emptyLogs: SyncLogPage = { items: [], page: 1, pageSize: PAGE_SIZE, total: 0 }

export default function SyncTasks() {
  const store = useStore()
  const [confirmDeletion, deletionDialog] = useDestructiveAction()
  const [targetFilter, setTargetFilter] = useState('')
  const [status, setStatus] = useState('all')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingTask, setPendingTask] = useState<{ task: SyncTaskRecord; unfinished: number } | null>(null)
  const [name, setName] = useState('')
  const [targetId, setTargetId] = useState('')
  const [scopeMode, setScopeMode] = useState<'batch' | 'fixed'>('batch')
  const [runId, setRunId] = useState('')
  const [articleIds, setArticleIds] = useState<string[]>([])
  const [batchArticles, setBatchArticles] = useState<typeof store.articles>([])
  const [batchLoading, setBatchLoading] = useState(false)
  const [categories, setCategories] = useState<readonly MysqlCategory[]>([])
  const [categoryMappings, setCategoryMappings] = useState<Record<string, string>>({})
  const [logsTask, setLogsTask] = useState<SyncTaskRecord | null>(null)
  const [logs, setLogs] = useState<SyncLogPage>(emptyLogs)
  const [logsBusy, setLogsBusy] = useState(false)
  const tasks = store.syncTasks.filter(task => (!targetFilter || task.targetId === targetFilter) && (status === 'all' || task.status === status))
  const mappings = store.fieldMappings.filter(item => item.targetId === targetId)
  const selectedArticles = useMemo(() => scopeMode === 'batch'
    ? batchArticles
    : store.articles.filter(article => articleIds.includes(article.id)), [scopeMode, batchArticles, articleIds, store.articles])
  const sourceCategories = useMemo(() => [...new Set(selectedArticles.map(article => {
    const value = article.fields.catType
    return (typeof value === 'string' ? value : value?.[0] ?? '').trim() || '未分类'
  }))].sort((left, right) => left.localeCompare(right, 'zh-CN')), [selectedArticles])
  const normalizeCategory = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  const resolvedCategoryIds = new Map(sourceCategories.map(source => {
    const matches = categories.filter(category => normalizeCategory(category.name) === normalizeCategory(source))
    return [source, Object.hasOwn(categoryMappings, source) ? categoryMappings[source] : matches.length === 1 ? String(matches[0].id) : '']
  }))
  const categoriesComplete = sourceCategories.length > 0 && sourceCategories.every(source =>
    categories.some(category => String(category.id) === resolvedCategoryIds.get(source)))

  useEffect(() => {
    setCategories([]); setCategoryMappings({})
    if (!targetId) return
    let cancelled = false
    void store.loadMysqlCategories(targetId).then(result => {
      if (cancelled) return
      if (result.ok) setCategories(result.value)
      else store.toastMsg(`栏目加载失败：${result.message}`, 'error')
    })
    return () => { cancelled = true }
  }, [targetId])

  useEffect(() => {
    setCategoryMappings(current => Object.fromEntries(sourceCategories.flatMap(category => current[category] ? [[category, current[category]]] : [])))
  }, [scopeMode, runId, articleIds.join(',')])

  useEffect(() => {
    let cancelled = false
    setBatchArticles([])
    setBatchLoading(false)
    if (scopeMode !== 'batch' || !runId) return () => { cancelled = true }
    setBatchLoading(true)
    void store.loadRunArticles(runId).then(result => {
      if (cancelled) return
      setBatchLoading(false)
      if (result.ok) setBatchArticles(result.items)
      else store.toastMsg(`批次数据加载失败：${result.message}`, 'error')
    })
    return () => { cancelled = true }
  }, [scopeMode, runId])

  const reset = () => { setPendingTask(null); setName(''); setTargetId(''); setScopeMode('batch'); setRunId(''); setArticleIds([]); setBatchArticles([]); setCategories([]); setCategoryMappings({}) }
  const prepareSave = () => {
    if (busy || batchLoading || !categoriesComplete || mappings.length < 2) return
    const resolvedMappings = sourceCategories.map(sourceCategory => {
      const targetCategory = categories.find(item => String(item.id) === resolvedCategoryIds.get(sourceCategory))!
      return { sourceCategory, targetCategoryId: targetCategory.id, targetCategoryName: targetCategory.name }
    })
    const first = resolvedMappings[0]
    if (!name.trim() || !targetId || !first || !categoriesComplete || (scopeMode === 'batch' ? !runId : articleIds.length === 0)) return
    const now = new Date().toISOString()
    const task: SyncTaskRecord = {
      id: SyncTaskId(crypto.randomUUID()), name: name.trim(), targetId,
      scope: scopeMode === 'batch' ? { mode: 'batch', runId } : { mode: 'fixed', articleIds },
      categoryId: first.targetCategoryId, categoryName: first.targetCategoryName, categoryMappings: resolvedMappings, status: 'queued', total: 0, processed: 0,
      succeeded: 0, failed: 0, skipped: 0, detail: '', createdAt: now, updatedAt: now, startedAt: null, finishedAt: null,
    }
    const unfinished = selectedArticles.filter(article => article.status !== 'done' || !article.rewritten?.trim()).length
    if (unfinished) {
      setPendingTask({ task, unfinished })
      return
    }
    void save(task)
  }
  const save = async (task: SyncTaskRecord) => {
    if (busy) return
    setBusy(true)
    try {
      const result = await store.saveSyncTask(task)
      if (!result.ok) return store.toastMsg(`保存失败：${result.message}`, 'error')
      setOpen(false)
      reset()
      store.toastMsg('同步任务已保存，可在列表中启动')
    } finally {
      setBusy(false)
    }
  }
  const start = async (task: SyncTaskRecord) => {
    const result = await store.startSyncTask(task.id)
    store.toastMsg(result.ok ? '同步任务已启动' : `启动失败：${result.message}`, result.ok ? 'success' : 'error')
  }
  const remove = async (task: SyncTaskRecord) => {
    const result = await store.deleteSyncTask(task.id)
    if (!result.ok) throw new Error(result.message)
    store.toastMsg('同步任务已删除')
  }
  const openLogs = async (task: SyncTaskRecord, page = 1) => {
    setLogsTask(task); setLogsBusy(true)
    const result = await store.loadSyncLogsPage(task.id, page, PAGE_SIZE)
    setLogsBusy(false)
    if (result.ok) setLogs(result.value); else store.toastMsg(`日志加载失败：${result.message}`, 'error')
  }

  return <div className="space-y-4">
    {deletionDialog}
    <FilterBar actions={<Button variant="primary" disabled={!store.syncTargets.length} onClick={() => setOpen(true)}><Plus className="size-3.5" /> 新建同步任务</Button>}>
      <FilterField label="目标数据源" className="w-56"><Select value={targetFilter} onChange={setTargetFilter} placeholder="全部数据源" options={store.syncTargets.map(target => ({ value: target.id, label: target.name }))} /></FilterField>
      <FilterField label="同步状态" className="w-40"><Select value={status} onChange={setStatus} options={[{ value: 'all', label: '全部状态' }, { value: 'queued', label: '待执行' }, { value: 'running', label: '同步中' }, { value: 'completed', label: '已完成' }, { value: 'partial', label: '部分完成' }, { value: 'failed', label: '失败' }]} /></FilterField>
    </FilterBar>
    <Card>
      <CardHead title="同步任务" desc="先保存同步范围和目标栏目，再手动启动；每条数据均保留同步日志" />
      {tasks.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1180px]"><thead className="border-b border-line bg-[#fafbfc]"><tr><Th>任务名称</Th><Th>同步范围</Th><Th>目标数据源</Th><Th>目标栏目</Th><Th>进度</Th><Th>成功/跳过/失败</Th><Th>状态</Th><Th>更新时间</Th><Th>操作</Th></tr></thead><tbody className="divide-y divide-line">{tasks.map(task => {
        const percentage = task.total ? Math.round(task.processed / task.total * 100) : 0
        return <tr key={task.id}><Td className="font-medium">{task.name}</Td><Td>{task.scope.mode === 'batch' ? `采集批次 ${task.scope.runId.slice(0, 8)}` : `固定数据 ${task.scope.articleIds.length} 条`}</Td><Td>{store.syncTargets.find(target => target.id === task.targetId)?.name ?? '已删除'}</Td><Td>{task.categoryMappings?.length ? `${task.categoryMappings.length} 个栏目已匹配` : `${task.categoryName}（${task.categoryId}）`}</Td><Td><div className="w-36"><div className="mb-1 flex justify-between text-[11px] text-mute"><span>{task.processed}/{task.total}</span><span>{percentage}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#edf0f4]"><div className="h-full rounded-full bg-brand" style={{ width: `${percentage}%` }} /></div></div></Td><Td>{task.succeeded} / {task.skipped} / <span className={task.failed ? 'text-[#c93a32]' : ''}>{task.failed}</span></Td><Td><Status task={task} /></Td><Td className="text-mute">{new Date(task.updatedAt).toLocaleString()}</Td><Td><div className="flex gap-1.5"><Button size="sm" variant="outline" disabled={task.status === 'running'} onClick={() => void start(task)}><Play className="size-3" /> 启动</Button><Button size="sm" variant="outline" onClick={() => void openLogs(task)}><Eye className="size-3" /> 日志</Button><Button size="sm" variant="outline" disabled={task.status === 'running'} onClick={() => confirmDeletion({ title: '删除同步任务', children: `确定删除同步任务“${task.name}”及其日志吗？`, onConfirm: () => remove(task) })}><Trash2 className="size-3" /></Button></div></Td></tr>
      })}</tbody></table></div> : <Empty text="暂无符合条件的同步任务" />}
    </Card>

    <Modal open={open} onClose={() => {
      if (busy) return
      if (pendingTask) setPendingTask(null)
      else { setOpen(false); reset() }
    }} title={pendingTask ? '确认创建同步任务' : '新建同步任务'} width={pendingTask ? 440 : 760}
      footer={pendingTask
        ? <><Button variant="outline" disabled={busy} onClick={() => setPendingTask(null)}>返回</Button><Button variant="primary" disabled={busy} onClick={() => void save(pendingTask.task)}>{busy && <Loader2 className="size-3.5 animate-spin" />} 继续创建</Button></>
        : <><Button variant="outline" disabled={busy} onClick={() => { setOpen(false); reset() }}>取消</Button><Button variant="primary" disabled={busy || batchLoading || !name.trim() || !targetId || !categoriesComplete || mappings.length < 2 || (scopeMode === 'batch' ? !runId : !articleIds.length)} onClick={prepareSave}>{busy && <Loader2 className="size-3.5 animate-spin" />} 保存任务</Button></>}>
      {pendingTask ? <p className="text-[13.5px] leading-relaxed">
        所选范围内有 <strong>{pendingTask.unfinished}</strong> 条数据尚未完成仿写。继续创建会保留这些数据在同步范围内。
      </p> : <>
      <div className="grid grid-cols-2 gap-4">
        <Field label="任务名称" required><input className="h-10 w-full rounded-lg border border-line px-3 outline-none focus:border-brand" value={name} onChange={event => setName(event.target.value)} placeholder="例如：安卓软件同步" /></Field>
        <Field label="目标数据源" required><Select value={targetId} onChange={setTargetId} placeholder="请选择目标数据库" options={store.syncTargets.map(target => ({ value: target.id, label: target.name }))} /></Field>
        <Field label="同步范围" required><Select value={scopeMode} onChange={value => setScopeMode(value as 'batch' | 'fixed')} options={[{ value: 'batch', label: '按采集批次' }, { value: 'fixed', label: '固定选择数据' }]} /></Field>
      </div>
      <div className="mt-4 rounded-xl border border-line bg-[#fafbfc] p-4">
        {scopeMode === 'batch' ? <Field label="待同步采集批次" required><Select value={runId} onChange={setRunId} placeholder="请选择一个采集批次" options={store.taskRuns.map(run => ({ value: run.id, label: `${store.tasks.find(task => task.id === run.taskId)?.name ?? '采集任务'} · 第 ${run.attempt} 次 · ${new Date(run.startedAt).toLocaleString()}` }))} /></Field> : <div><div className="mb-3 text-[13px] font-medium">选择固定数据（已选 {articleIds.length} 条）</div><div className="max-h-56 space-y-1 overflow-y-auto">{store.articles.map(article => <label key={article.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-white"><input type="checkbox" checked={articleIds.includes(article.id)} onChange={event => setArticleIds(current => event.target.checked ? [...current, article.id] : current.filter(id => id !== article.id))} /><span className="truncate">{article.fields.apptitle || article.title}</span><span className="ml-auto shrink-0 text-[11px] text-mute">{store.siteName(article.siteId)}</span></label>)}</div></div>}
      </div>
      <div className="mt-4 overflow-hidden rounded-xl border border-line">
        {sourceCategories.length > 0 && (
          <div className="border-b border-line px-4 py-2.5 text-[12px] text-mute">
            已匹配 {sourceCategories.filter(source => resolvedCategoryIds.get(source)).length} / {sourceCategories.length} 个栏目
          </div>
        )}
        <div className="grid grid-cols-2 border-b border-line bg-[#f7f8fa] px-4 py-2.5 text-[12px] font-medium"><span>本地数据栏目（catType）</span><span>目标库栏目（v9_category）</span></div>
        {batchLoading ? <div className="flex items-center justify-center gap-2 px-4 py-8 text-[12.5px] text-mute"><Loader2 className="size-4 animate-spin" /> 正在读取批次数据和栏目…</div> : sourceCategories.length ? <div className="max-h-64 overflow-y-auto divide-y divide-line">{sourceCategories.map(sourceCategory => <div key={sourceCategory} className="grid grid-cols-2 items-center gap-4 px-4 py-3"><div><div className="font-medium">{sourceCategory}</div><div className="mt-0.5 text-[11px] text-mute">{selectedArticles.filter(article => { const value = article.fields.catType; return ((typeof value === 'string' ? value : value?.[0] ?? '').trim() || '未分类') === sourceCategory }).length} 条数据</div></div><Select value={resolvedCategoryIds.get(sourceCategory) ?? ''} onChange={value => setCategoryMappings(current => ({ ...current, [sourceCategory]: value }))} placeholder={targetId ? '请选择对应目标栏目' : '请先选择目标库'} options={categories.map(category => ({ value: String(category.id), label: `${category.name}（ID: ${category.id}）` }))} /></div>)}</div> : <div className="px-4 py-8 text-center text-[12.5px] text-mute">{runId || articleIds.length ? '所选范围内没有可同步的数据栏目' : '请先选择采集批次或固定数据，系统将自动汇总其中的栏目'}</div>}
      </div>
      {targetId && mappings.length < 2 && <div className="mt-3 rounded-lg border border-[#f2b85c] bg-[#fff4e0] px-3 py-2 text-[12.5px] text-[#b36b00]">该数据源尚未完成 v9_download_cg 和 v9_download_cg_data 两张表的字段映射</div>}
      </>}
    </Modal>

    <Modal open={!!logsTask} onClose={() => { setLogsTask(null); setLogs(emptyLogs) }} title={`同步日志${logsTask ? ` · ${logsTask.name}` : ''}`} width={980} footer={<Button variant="outline" onClick={() => setLogsTask(null)}>关闭</Button>}>
      {logsBusy ? <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-brand" /></div> : logs.items.length ? <><div className="crawler-sync-log-table rounded-xl border border-line"><table className="w-full table-fixed"><colgroup>{[20, 21, 12, 8, 7, 14, 18].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup><thead className="bg-[#fafbfc]"><tr><Th>软件名称</Th><Th>原始地址</Th><Th>目标内容 ID</Th><Th>栏目 ID</Th><Th>状态</Th><Th>说明</Th><Th>时间</Th></tr></thead><tbody className="divide-y divide-line">{logs.items.map(log => <tr key={log.id} className="hover:bg-[#fafbfc]"><Td>{log.title}</Td><Td className="max-w-[240px] truncate" title={log.sourceUrl}>{log.sourceUrl}</Td><Td>{log.contentId ?? '—'}</Td><Td>{log.categoryId}</Td><Td>{log.status === 'succeeded' ? <Badge tone="green">成功</Badge> : log.status === 'skipped' ? <Badge>跳过</Badge> : <Badge tone="red">失败</Badge>}</Td><Td className="max-w-[260px] truncate text-mute" title={log.detail}>{log.detail || '—'}</Td><Td className="whitespace-nowrap text-mute">{new Date(log.createdAt).toLocaleString()}</Td></tr>)}</tbody></table></div><div className="mt-4"><Pagination page={logs.page} pageSize={logs.pageSize} total={logs.total} onPageChange={page => { if (logsTask) void openLogs(logsTask, page) }} /></div></> : <Empty text="该任务暂无同步日志" />}
    </Modal>
  </div>
}

function Status({ task }: { task: SyncTaskRecord }) {
  if (task.status === 'running') return <Badge><Loader2 className="size-3 animate-spin" /> 同步中</Badge>
  if (task.status === 'completed') return <Badge tone="green"><CheckCircle2 className="size-3" /> 已完成</Badge>
  if (task.status === 'partial') return <Badge tone="red"><XCircle className="size-3" /> 部分完成</Badge>
  if (task.status === 'failed') return <Badge tone="red"><XCircle className="size-3" /> 失败</Badge>
  return <Badge>待执行</Badge>
}
