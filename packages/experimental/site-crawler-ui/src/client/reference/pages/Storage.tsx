// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useState } from 'react'
import { Search, Package, FileJson, Image as ImageIcon, Eye, Trash2, ChevronLeft, ChevronRight, X, Stamp, FolderOpen, ExternalLink } from 'lucide-react'
import { useDestructiveAction, Card, Badge, Button, Select, FilterBar, FilterField, Th, Td, Empty, Pagination, cx } from '../ui.tsx'
import { useStore, type Resource } from '../store.tsx'
import { LocalResourceImage } from '../LocalResourceImage.tsx'

type Kind = 'all' | Resource['kind']

export default function Storage() {
  const { resources, deleteResource, openResourceDirectory, sites, siteName, tasks, toastMsg, loadResourcesPage } = useStore()
  const [confirmDeletion, deletionDialog] = useDestructiveAction()
  const [items, setItems] = useState<Resource[]>([])
  const [kind, setKind] = useState<Kind>('all')
  const [site, setSite] = useState('')
  const [kw, setKw] = useState('')
  const [query, setQuery] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<number | null>(null)

  const list = items
  const images = list.filter((r) => r.kind === 'image')
  const cur = preview !== null ? images[preview] : null

  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    void loadResourcesPage(page, pageSize, site, kind, query).then(result => {
      if (!current) return
      if (result.ok) { setItems(result.items); setTotal(result.total) }
      else setError(result.message)
    }).catch(failure => {
      if (current) setError(failure instanceof Error ? failure.message : String(failure))
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [page, pageSize, site, kind, query, refreshCount])

  useEffect(() => {
    if (preview === null) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreview(null)
      if (e.key === 'ArrowRight') setPreview((p) => (p === null ? p : (p + 1) % images.length))
      if (e.key === 'ArrowLeft') setPreview((p) => (p === null ? p : (p - 1 + images.length) % images.length))
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [preview, images.length])

  const count = (k: Resource['kind']) => resources.filter((r) => r.kind === k).length

  return (
    <div className="space-y-4">
      {deletionDialog}
      <div className="grid grid-cols-3 gap-3">
        {[
          [FolderOpen, '全部资源', resources.length, '/data/crawler'],
          [ImageIcon, '图片', count('image'), `已打水印 ${resources.filter((r) => r.watermarked).length}`],
          [Package, 'APK / XAPK', count('apk'), '已校验签名'],
        ].map(([I, l, n, s]: any) => (
          <Card key={l} className="flex items-center gap-3 px-4 py-3.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-[#eef1ff] text-brand"><I className="size-4" /></span>
            <div>
              <div className="text-[12px] text-mute">{l}</div>
              <div className="text-[18px] font-semibold tabular-nums">{n} <span className="text-[11.5px] font-normal text-mute">{s}</span></div>
            </div>
          </Card>
        ))}
      </div>

      <FilterBar>
        <FilterField label="资源类型" className="w-36"><Select value={kind} onChange={(value) => { setKind(value as Kind); setPage(1) }} options={[{ value: 'all', label: '全部类型' }, { value: 'image', label: '图片' }, { value: 'apk', label: 'APK' }]} /></FilterField>
        <FilterField label="采集站点" className="w-44"><Select value={site} onChange={(value) => { setSite(value); setPage(1) }} placeholder="全部站点" options={sites.map((s) => ({ value: s.id, label: s.name }))} /></FilterField>
        <FilterField label="关键词" className="min-w-[320px] flex-1"><form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setQuery(kw.trim()); setPage(1); setRefreshCount(count => count + 1) }}><div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-line bg-white px-3"><Search className="size-3.5 text-mute" /><input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="文件名、路径或来源网址" className="min-w-0 flex-1 text-[13px] outline-none placeholder:text-[#b0b4ba]" /></div><Button variant="outline">查询</Button></form></FilterField>
      </FilterBar>

      {error && <div className="rounded-lg border border-[#f2c6c2] bg-[#fff8f7] px-3 py-2 text-[12.5px] text-[#c93a32]">加载失败：{error} <button className="ml-2 text-brand" onClick={() => setRefreshCount(count => count + 1)}>重试</button></div>}

      <Card className="overflow-hidden">
        <div className="crawler-table-scroll">
        <table className="crawler-data-table table-fixed">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th className="w-[76px]">预览</Th><Th className="w-[220px]">文件名</Th><Th className="w-[90px]">类型</Th><Th className="w-[170px]">站点 / 任务</Th><Th className="w-[100px]">大小</Th><Th className="w-[300px]">详情页网址</Th><Th className="w-[320px]">本地路径</Th><Th className="w-[150px]">采集时间</Th><Th className="crawler-table-actions w-[150px] bg-[#fafbfc] text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {!loading && list.map((r) => {
              const imgIdx = images.indexOf(r)
              return (
                <tr key={r.id} className="hover:bg-[#fafbfc]">
                  <Td>
                    {r.kind === 'image' ? (
                      <button onClick={() => setPreview(imgIdx)} className="group relative block size-12 overflow-hidden rounded-lg border border-line">
                        <LocalResourceImage id={r.id} alt={r.name} className="size-full object-cover" />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"><Eye className="size-4 text-white" /></span>
                      </button>
                    ) : (
                      <span className="flex size-12 items-center justify-center rounded-lg border border-line bg-[#fafbfc] text-[#6b7078]">{r.kind === 'apk' ? <Package className="size-5" /> : <FileJson className="size-5" />}</span>
                    )}
                  </Td>
                  <Td><span className="font-mono text-[12.5px]">{r.name}</span>{r.watermarked && <span className="ml-2"><Badge tone="blue"><Stamp className="size-3" /> 水印</Badge></span>}</Td>
                  <Td><Badge tone={r.kind === 'image' ? 'violet' : r.kind === 'apk' ? 'blue' : 'gray'}>{{ image: '图片', apk: 'APK', json: 'JSON' }[r.kind]}</Badge></Td>
                  <Td>
                    <div className="text-[13px]">{siteName(r.siteId)}</div>
                    <div className="max-w-[160px] truncate text-[11.5px] text-mute">{tasks.find((t) => t.id === r.taskId)?.name ?? '—'}</div>
                  </Td>
                  <Td className="tabular-nums text-[#5b5f66]">{r.size}</Td>
                  <Td>
                    {r.detailUrl ? <a href={r.detailUrl} target="_blank" rel="noreferrer" title={r.detailUrl} className="flex items-center gap-1 truncate font-mono text-[11.5px] text-brand"><span className="truncate">{r.detailUrl}</span><ExternalLink className="size-3 shrink-0" /></a> : <span className="text-mute">—</span>}
                  </Td>
                  <Td className="max-w-[260px] truncate font-mono text-[11.5px] text-mute" >{r.path}</Td>
                  <Td className="text-[12.5px] text-mute tabular-nums">{r.time}</Td>
                  <Td className="crawler-table-actions bg-white text-right">
                    <div className="crawler-resource-actions">
                      {r.kind === 'image' && <button type="button" title="预览图片" aria-label="预览图片" onClick={() => setPreview(imgIdx)}><Eye /></button>}
                      <button type="button" title="打开所在目录" aria-label="打开所在目录" onClick={() => void openResourceDirectory(r.id)}><FolderOpen /></button>
                      <button type="button" title="删除资源" aria-label="删除资源" className="crawler-resource-delete" onClick={() => confirmDeletion({
                        title: '删除本地资源',
                        children: `确定删除“${r.path}”吗？文件被其他资源共用时，会在最后一条记录删除后移除。`,
                        onConfirm: async () => {
                          await deleteResource(r.id)
                          if (items.length === 1 && page > 1) setPage(page - 1)
                          setRefreshCount(count => count + 1)
                          toastMsg('资源已删除')
                        },
                      })}><Trash2 /></button>
                    </div>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
        {loading && <div className="flex h-40 items-center justify-center"><span className="size-5 animate-spin rounded-full border-2 border-line border-t-brand" /></div>}
        {!loading && !list.length && <Empty text="暂无资源，运行采集任务后会自动保存到本地" />}
        {total > 0 && <div className="border-t border-line px-4 py-3"><Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1) }} /></div>}
      </Card>

      {cur && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1115]/90" onClick={() => setPreview(null)}>
          <div className="flex items-center justify-between px-6 py-4 text-white" onClick={(e) => e.stopPropagation()}>
            <div>
              <div className="font-mono text-[13px]">{cur.name}</div>
              <div className="mt-0.5 font-mono text-[11.5px] text-white/50">{cur.path}</div>
            </div>
            <div className="flex items-center gap-4 text-[12.5px] text-white/70">
              <span>{siteName(cur.siteId)} · {cur.size}</span>
              {cur.watermarked && <span className="flex items-center gap-1"><Stamp className="size-3.5" /> 已打水印</span>}
              <span className="tabular-nums">{preview! + 1} / {images.length}</span>
              <button onClick={() => setPreview(null)} className="rounded-md p-1.5 hover:bg-white/10"><X className="size-4" /></button>
            </div>
          </div>
          <div className="relative flex flex-1 items-center justify-center px-20 pb-6">
            <button onClick={(e) => { e.stopPropagation(); setPreview((preview! - 1 + images.length) % images.length) }} className="absolute left-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronLeft className="size-5" /></button>
            <div className="relative max-h-full" onClick={(e) => e.stopPropagation()}>
              <LocalResourceImage id={cur.id} alt={cur.name} className="max-h-[calc(100vh-180px)] max-w-full rounded-lg" />
            </div>
            <button onClick={(e) => { e.stopPropagation(); setPreview((preview! + 1) % images.length) }} className="absolute right-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronRight className="size-5" /></button>
          </div>
          <div className="flex justify-center gap-2 pb-5" onClick={(e) => e.stopPropagation()}>
            {images.map((im, i) => (
              <button key={im.id} onClick={() => setPreview(i)} className={cx('size-12 overflow-hidden rounded-md border-2', i === preview ? 'border-white' : 'border-transparent opacity-50 hover:opacity-80')}>
                <LocalResourceImage id={im.id} alt={im.name} className="size-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
