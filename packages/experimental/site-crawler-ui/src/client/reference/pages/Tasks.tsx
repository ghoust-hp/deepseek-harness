// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useState } from 'react'
import { Plus, Pencil, Pause, Play, RotateCcw, Trash2, Loader2, CheckCircle2, Clock, XCircle, CirclePause, List, FileText, Stamp, AlertTriangle, FolderOpen, Eye, Eraser, ExternalLink, Database } from 'lucide-react'
import { DestructiveDialog, Card, Badge, Button, Progress, Field, FilterBar, FilterField, Input, Select, Toggle, Modal, Th, Td, Empty, Pagination, cx } from '../ui.tsx'
import { useStore, now, WM_LABEL, type Article, type Task, type TaskStatus } from '../store.tsx'

const ST: Record<TaskStatus, { l: string; tone: 'gray' | 'blue' | 'green' | 'red' | 'amber'; i: typeof Clock }> = {
  pending: { l: '待执行', tone: 'gray', i: Clock },
  running: { l: '运行中', tone: 'blue', i: Loader2 },
  pausing: { l: '正在暂停', tone: 'amber', i: Loader2 },
  cancelling: { l: '正在取消', tone: 'amber', i: Loader2 },
  cancelled: { l: '已取消', tone: 'gray', i: XCircle },
  paused: { l: '已暂停', tone: 'amber', i: CirclePause },
  failed: { l: '失败', tone: 'red', i: XCircle },
  done: { l: '已完成', tone: 'green', i: CheckCircle2 },
}

type Form = { name: string; siteId: string; startPage: string; endPage: string; listRuleId: string; detailRuleId: string; storageRoot: string; watermark: boolean }
const blank: Form = { name: '', siteId: '', startPage: '1', endPage: '10', listRuleId: '', detailRuleId: '', storageRoot: '', watermark: true }

export default function Tasks() {
  const { tasks, articles, retryTaskImages, saveTask, deleteTask, startTask, pauseTask, sites, rules, siteName, toastMsg, pickDirectory, loadTaskArticlesPage, clearTaskArticles } = useStore()
  const [filter, setFilter] = useState<TaskStatus | 'all'>('all')
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(blank)
  const [del, setDel] = useState<Task | null>(null)
  const [editing, setEditing] = useState<Task | null>(null)
  const [detailTask, setDetailTask] = useState<Task | null>(null)
  const [clearTask, setClearTask] = useState<Task | null>(null)
  const [taskArticles, setTaskArticles] = useState<Article[]>([])
  const [articlePage, setArticlePage] = useState(1)
  const [articleTotal, setArticleTotal] = useState(0)
  const [articlePageSize, setArticlePageSize] = useState(10)
  const [articleLoading, setArticleLoading] = useState(false)

  useEffect(() => {
    if (!detailTask) return
    setArticleLoading(true)
    void loadTaskArticlesPage(detailTask.id, articlePage, articlePageSize).then(result => {
      if (result.ok) { setTaskArticles(result.items); setArticleTotal(result.total) }
      else toastMsg(`加载失败：${result.message}`, 'error')
      setArticleLoading(false)
    })
  }, [detailTask?.id, articlePage, articlePageSize])

  const site = sites.find((s) => s.id === f.siteId)
  const listRules = rules.filter((r) => r.siteId === f.siteId && r.type === 'list' && r.tested && r.code)
  const detailRules = rules.filter((r) => r.siteId === f.siteId && r.type === 'detail' && r.tested && r.code)
  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? '已删除'

  const pickSite = (id: string) => {
    const s = sites.find((x) => x.id === id)
    const lr = rules.find((r) => r.siteId === id && r.type === 'list')
    const dr = rules.find((r) => r.siteId === id && r.type === 'detail')
    setF({ ...f, siteId: id, listRuleId: lr?.id ?? '', detailRuleId: dr?.id ?? '', watermark: !!s?.watermark })
  }

  const sp = Number(f.startPage), ep = Number(f.endPage)
  const pageErr = !Number.isInteger(sp) || !Number.isInteger(ep) || sp < 1 || ep < sp ? '页码需为正整数，且结束页码 ≥ 开始页码' : ''
  const valid = f.siteId && !pageErr && f.listRuleId && f.detailRuleId

  const create = async () => {
    if (!valid) return
    const t: Task = {
      id: editing?.id ?? crypto.randomUUID(), revision: editing?.revision ?? 0, name: f.name.trim() || `${site!.name} 第 ${sp}-${ep} 页`, siteId: f.siteId, startPage: sp, endPage: ep,
      watermark: f.watermark, listRuleId: f.listRuleId, detailRuleId: f.detailRuleId, status: 'pending', collected: 0, total: (ep - sp + 1) * 24, retries: 0, createdAt: now(),
      storageRoot: f.storageRoot,
    }
    if (!await saveTask(t)) return
    setOpen(false)
    setEditing(null)
    setFilter('all')
    toastMsg('任务已创建，状态：待执行')
  }

  const counts = (s: TaskStatus) => tasks.filter((t) => t.status === s).length
  const list = tasks.filter((t) => filter === 'all' || t.status === filter)

  return (
    <div className="space-y-4">
      <FilterBar actions={<Button variant="primary" onClick={() => { setF(blank); setOpen(true) }}><Plus className="size-3.5" /> 新建采集任务</Button>}>
        <FilterField label="任务状态"><div className="flex gap-1 rounded-lg bg-[#f2f3f5] p-0.5">
          {([['all', '全部', tasks.length], ...(['pending', 'running', 'paused', 'failed', 'done'] as TaskStatus[]).map((s) => [s, ST[s].l, counts(s)])] as [string, string, number][]).map(([k, l, n]) => (
            <button key={k} onClick={() => setFilter(k as never)} className={cx('h-7 rounded-md px-3 text-[12.5px]', filter === k ? 'bg-white font-medium shadow-sm' : 'text-[#5b5f66] hover:text-ink')}>
              {l} <span className="ml-0.5 text-mute tabular-nums">{n}</span>
            </button>
          ))}
        </div></FilterField>
      </FilterBar>

      <Card className="overflow-hidden">
        <div className="crawler-table-overflow"><table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th>任务</Th><Th>采集规则</Th><Th>页码</Th><Th>水印</Th><Th>状态</Th><Th className="w-[180px]">进度</Th><Th className="text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((t) => {
              const S = ST[t.status]
              const images = articles.filter(article => article.taskId === t.id).flatMap(article => article.images ?? [])
              const failedImages = images.filter(image => image.status === 'failed')
              const downloadedImages = images.filter(image => image.status === 'done').length
              const hasPendingImages = downloadedImages + failedImages.length < images.length
              const imageStatus = t.status === 'done' || (t.status === 'running' && t.total > 0 && t.collected >= t.total)
                ? hasPendingImages ? '图片处理中' : failedImages.length ? '图片处理失败' : null
                : null
              const taskBusy = t.status === 'running' || t.status === 'pausing' || t.status === 'cancelling'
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
                    <Badge tone={S.tone}><S.i className={cx('size-3', taskBusy && 'animate-spin')} /> {imageStatus ?? S.l}</Badge>
                    {t.status === 'failed' && t.error && <div className="mt-1.5 flex max-w-[200px] items-start gap-1 text-[11.5px] leading-snug text-[#c93a32]"><AlertTriangle className="mt-px size-3 shrink-0" />{t.error}</div>}
                    {t.retries > 0 && <div className="mt-1 text-[11.5px] text-mute">已重试 {t.retries} 次</div>}
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Progress value={pct} tone={t.status === 'done' ? 'green' : t.status === 'failed' || t.status === 'paused' ? 'amber' : 'brand'} />
                      <span className="w-9 text-right text-[12px] text-mute tabular-nums">{pct}%</span>
                    </div>
                    <div className="mt-1 text-[11.5px] text-mute tabular-nums">正文 {t.collected} / {t.total} 条</div>
                    {images.length > 0 && <div className="mt-1 text-[11.5px] text-mute">图片 {downloadedImages} / {images.length} 张{failedImages.length > 0 && <> · {failedImages.length} 失败 <Button variant="ghost" title={failedImages[0]?.error} onClick={() => void retryTaskImages(t.id)}>重试图片</Button></>}</div>}
                  </Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      {t.status === 'pending' && <Button variant="outline" className="h-7 px-2.5" onClick={async () => { if (await startTask(t)) toastMsg('任务已开始') }}><Play className="size-3.5" /> 开始</Button>}
                      {t.status === 'running' && <Button variant="outline" className="h-7 px-2.5" onClick={() => pauseTask(t)}><Pause className="size-3.5" /> 暂停</Button>}
                      {t.status === 'paused' && <Button variant="outline" className="h-7 px-2.5" onClick={() => startTask(t)}><Play className="size-3.5" /> 继续</Button>}
                      {t.status === 'failed' && <Button variant="outline" className="h-7 px-2.5" onClick={() => startTask(t)}><RotateCcw className="size-3.5" /> 失败重试</Button>}
                      {!taskBusy && <Button variant="ghost" className="h-7 w-7 px-0" title="编辑任务" onClick={() => { setEditing(t); setF({ name: t.name, siteId: t.siteId, startPage: String(t.startPage), endPage: String(t.endPage), listRuleId: t.listRuleId, detailRuleId: t.detailRuleId, storageRoot: t.storageRoot, watermark: t.watermark }); setOpen(true) }}><Pencil className="size-3.5" /></Button>}
                      <Button variant="ghost" className="h-7 w-7 px-0 text-[#c93a32] hover:bg-[#fdf4f3]" title="删除任务" disabled={taskBusy} onClick={() => setDel(t)}><Trash2 className="size-3.5" /></Button>
                      <span className="mx-0.5 h-5 w-px self-center bg-line" />
                      <Button variant="ghost" className="h-7 px-2" onClick={() => { setDetailTask(t); setArticlePage(1) }}><Eye className="size-3.5" /> 详情</Button>
                      <Button variant="ghost" className="h-7 px-2 text-[#c17600]" disabled={taskBusy} onClick={() => setClearTask(t)}><Eraser className="size-3.5" /> 清空</Button>
                    </div>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
        {!list.length && <Empty text="没有符合条件的任务" />}
      </Card>

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null) }} title={editing ? '编辑采集任务' : '新建采集任务'} width={600}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>取消</Button><Button variant="primary" disabled={!valid} onClick={create}><Plus className="size-3.5" /> 新增任务</Button></>}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="采集站点" required><Select value={f.siteId} onChange={pickSite} placeholder="请选择站点" options={sites.map((s) => ({ value: s.id, label: s.name }))} /></Field>
            <Field label="任务名称" hint="留空自动生成"><Input value={f.name} onChange={(v) => setF({ ...f, name: v })} placeholder={site ? `${site.name} 第 ${f.startPage}-${f.endPage} 页` : ''} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="开始页码" required><Input type="number" value={f.startPage} onChange={(v) => setF({ ...f, startPage: v })} /></Field>
            <Field label="结束页码" required><Input type="number" value={f.endPage} onChange={(v) => setF({ ...f, endPage: v })} /></Field>
          </div>
          {pageErr && <div className="-mt-2 text-[12px] text-[#c93a32]">{pageErr}</div>}

          <Field label="采集存放地点" hint="不选择时使用插件默认资源目录；图片会按站点和日期自动分目录">
            <div className="flex gap-2">
              <Input value={f.storageRoot} onChange={(v) => setF({ ...f, storageRoot: v })} placeholder="默认资源目录" />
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
                <Select value={f.listRuleId} onChange={(v) => setF({ ...f, listRuleId: v })} placeholder={f.siteId && !listRules.length ? '暂无测试通过的列表规则' : '请选择'} options={listRules.map((r) => ({ value: r.id, label: r.name }))} />
              </Field>
              <Field label="详情页规则" required>
                <Select value={f.detailRuleId} onChange={(v) => setF({ ...f, detailRuleId: v })} placeholder={f.siteId && !detailRules.length ? '暂无测试通过的详情规则' : '请选择'} options={detailRules.map((r) => ({ value: r.id, label: r.name }))} />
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
            <Toggle on={f.watermark && !!site?.watermark} onChange={(v) => site?.watermark && setF({ ...f, watermark: v })} />
          </div>
        </div>
      </Modal>

      <DestructiveDialog open={!!del} onClose={() => setDel(null)} title="删除任务" onConfirm={async () => { if (del && await deleteTask(del)) { setDel(null); toastMsg('任务已删除') } }}>
        <p>确定删除任务 <b>{del?.name}</b> 吗？已采集的资源不会被删除。</p>
      </DestructiveDialog>

      <Modal open={!!detailTask} onClose={() => setDetailTask(null)} title="任务采集详情" width={1120}
        footer={<Button variant="outline" onClick={() => setDetailTask(null)}>关闭</Button>}>
        {detailTask && <div className="mb-4 rounded-xl border border-line bg-[#fafbfc] p-4">
          <div className="flex items-start justify-between gap-6"><div><div className="text-[15px] font-medium text-ink">{detailTask.name}</div><div className="mt-1 text-[12px] text-mute">创建于 {detailTask.createdAt}</div></div><Badge tone={ST[detailTask.status].tone}><Database className="size-3" /> {ST[detailTask.status].l}</Badge></div>
          <div className="mt-4 grid grid-cols-4 divide-x divide-line rounded-lg bg-white py-3 shadow-[0_0_0_1px_#e7e8eb]">
            {[['采集站点', siteName(detailTask.siteId)], ['列表规则', ruleName(detailTask.listRuleId)], ['详情规则', ruleName(detailTask.detailRuleId)], ['已采集数据', `${articleTotal} 条`]].map(([label, value]) => <div key={label} className="min-w-0 px-4"><div className="text-[11.5px] text-mute">{label}</div><div className="mt-1 truncate text-[13px] font-medium text-ink" title={value}>{value}</div></div>)}
          </div>
        </div>}
        <div className="overflow-hidden rounded-xl border border-line">
          <div className="scroll-thin max-h-[420px] overflow-auto"><table className="min-w-[980px] w-full table-fixed"><thead className="sticky top-0 z-10 bg-[#fafbfc]"><tr><Th className="w-[170px]">软件名</Th><Th className="w-[300px]">SEO 标题</Th><Th className="w-[90px]">版本</Th><Th className="w-[90px]">大小</Th><Th className="w-[250px]">原始网址</Th><Th className="w-[160px]">采集时间</Th></tr></thead>
            <tbody className="divide-y divide-line">{taskArticles.map(article => <tr key={article.id} className="hover:bg-[#fafbfc]"><Td><div className="truncate font-medium" title={String(article.fields.apptitle || article.fields.apkname || '')}>{String(article.fields.apptitle || article.fields.apkname || '—')}</div></Td><Td><div className="truncate" title={article.title}>{article.title}</div></Td><Td><div className="truncate">{String(article.fields.version || '—')}</div></Td><Td>{`${String(article.fields.filesize || '—')} ${String(article.fields.byteType || '')}`}</Td><Td><a href={article.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-brand"><span className="truncate">{article.sourceUrl}</span><ExternalLink className="size-3 shrink-0" /></a></Td><Td className="text-mute">{article.time}</Td></tr>)}</tbody>
          </table>
          {articleLoading && <div className="flex h-28 items-center justify-center"><Loader2 className="size-5 animate-spin text-brand" /></div>}
          {!articleLoading && !taskArticles.length && <Empty text="该任务暂无采集数据" />}
          </div>
          {articleTotal > 0 && <div className="border-t border-line bg-white px-4 py-3"><Pagination page={articlePage} pageSize={articlePageSize} total={articleTotal} onPageChange={setArticlePage} onPageSizeChange={size => { setArticlePageSize(size); setArticlePage(1) }} /></div>}
        </div>
      </Modal>

      <DestructiveDialog open={!!clearTask} onClose={() => setClearTask(null)} title="清空任务采集数据" onConfirm={async () => { if (clearTask && await clearTaskArticles(clearTask.id)) setClearTask(null) }} confirmLabel="确认清空">
        <p>确定清空任务 <b>{clearTask?.name}</b> 的全部采集数据吗？对应的本地缩略图和介绍组图也会删除。图片删除失败不会阻止内容数据清空。</p>
      </DestructiveDialog>
    </div>
  )
}
