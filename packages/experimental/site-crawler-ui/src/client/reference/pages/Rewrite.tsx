// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useState } from 'react'
import { Sparkles, Eye, Loader2, Search, ExternalLink, Trash2, ChevronLeft, ChevronRight, ImageIcon, X, Check } from 'lucide-react'
import { Card, CardHead, Badge, Button, Select, Drawer, Modal, Th, Td, Empty, Field, FilterBar, FilterField, Input, Pagination, cx } from '../ui.tsx'
import { useStore, FIXED_DETAIL_FIELD_META, type Article } from '../store.tsx'

const labels = new Map(FIXED_DETAIL_FIELD_META)
const columnWidth: Record<string, string> = {
  title: 'w-[320px]', seokeyword: 'w-[260px]', apptitle: 'w-[220px]', thumb: 'w-[88px]', keywords: 'w-[180px]',
  contenturl: 'w-[260px]', apkname: 'w-[180px]', apkpgname: 'w-[220px]', md5value: 'w-[260px]', product: 'w-[200px]',
  version: 'w-[120px]', filesize: 'w-[100px]', byteType: 'w-[90px]', bah: 'w-[180px]', catType: 'w-[130px]', photos: 'w-[250px]', content: 'w-[320px]',
}
const leadingKeys = ['thumb', 'apptitle', 'title', 'version', 'filesize', 'photos'] as const
const orderedColumns = [
  ...leadingKeys.map(key => ({ key, label: key === 'apptitle' ? '软件名' : labels.get(key) ?? key })),
  { key: 'siteName', label: '站点名' },
  ...FIXED_DETAIL_FIELD_META.filter(([key]) => !leadingKeys.includes(key as typeof leadingKeys[number])).map(([key, label]) => ({ key, label })),
  { key: 'collectedAt', label: '采集时间' },
]
const field = (article: Article, key: string) => {
  const value = article.fields[key]
  return Array.isArray(value) ? value.join(', ') : value ?? ''
}
const images = (article: Article) => [...new Set([field(article, 'thumb'), ...field(article, 'photos').split(',')].map(value => value.trim()).filter(Boolean))]
const galleryImages = (article: Article) => [...new Set(field(article, 'photos').split(',').map(value => value.trim()).filter(Boolean))]
type ImagePreview = { readonly urls: readonly string[]; readonly index: number }

export default function Rewrite() {
  const { sites, siteName, prompts, activePrompt, toastMsg, loadArticlesPage, saveArticleRewrite, deleteArticles } = useStore()
  const [items, setItems] = useState<Article[]>([])
  const [site, setSite] = useState('')
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [rewriteStatus, setRewriteStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [detailId, setDetailId] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImagePreview | null>(null)
  const [deleting, setDeleting] = useState<string[]>([])
  const [rewriteIds, setRewriteIds] = useState<string[]>([])
  const [rewritePromptId, setRewritePromptId] = useState(activePrompt)
  const [loadingAll, setLoadingAll] = useState(false)
  const [rewriteCache, setRewriteCache] = useState<Record<string, Partial<Article>>>({})
  const [rewriteSource, setRewriteSource] = useState<Record<string, Article>>({})
  const [statusPool, setStatusPool] = useState<Article[]>([])
  const current = items.find(article => article.id === detailId)
  const visibleItems = rewriteStatus === 'all' ? items : items.filter(article => article.status === rewriteStatus)

  const load = async () => {
    setLoading(true)
    const result = await loadArticlesPage(rewriteStatus === 'all' ? page : 1, rewriteStatus === 'all' ? pageSize : 100000, site, query)
    if (result.ok) {
      const hydrated = result.items.map(article => ({ ...article, ...rewriteCache[article.id] }))
      if (rewriteStatus === 'all') { setItems(hydrated); setStatusPool([]); setTotal(result.total) }
      else {
        const filtered = hydrated.filter(article => article.status === rewriteStatus)
        setStatusPool(filtered); setItems(filtered.slice((page - 1) * pageSize, page * pageSize)); setTotal(filtered.length)
      }
      setError(''); setSelected([])
    } else setError(result.message)
    setLoading(false)
  }
  useEffect(() => { void load() }, [page, pageSize, site, query, rewriteStatus])
  useEffect(() => {
    if (!preview) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null)
      if (event.key === 'ArrowRight') setPreview(value => value && ({ ...value, index: (value.index + 1) % value.urls.length }))
      if (event.key === 'ArrowLeft') setPreview(value => value && ({ ...value, index: (value.index - 1 + value.urls.length) % value.urls.length }))
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [preview?.urls])

  const requestRewrite = (ids: string[]) => {
    const available = [...items, ...statusPool]
    setRewriteSource(Object.fromEntries(available.filter(article => ids.includes(article.id)).map(article => [article.id, article])))
    setRewriteIds(ids)
    setRewritePromptId(activePrompt)
  }
  const requestRewriteAll = async () => {
    if (!total) return
    if (rewriteStatus !== 'all') { requestRewrite(statusPool.map(article => article.id)); return }
    setLoadingAll(true)
    const result = await loadArticlesPage(1, total, site, query)
    setLoadingAll(false)
    if (!result.ok) { toastMsg(`加载全部数据失败：${result.message}`); return }
    const hydrated = result.items.map(article => ({ ...article, ...rewriteCache[article.id] }))
    const targets = rewriteStatus === 'all' ? hydrated : hydrated.filter(article => article.status === rewriteStatus)
    if (!targets.length) { toastMsg('当前筛选条件下没有可仿写的数据'); return }
    setRewriteSource(Object.fromEntries(targets.map(article => [article.id, article])))
    setRewriteIds(targets.map(article => article.id))
    setRewritePromptId(activePrompt)
  }
  const rewrite = async () => {
    const selectedPrompt = prompts.find(item => item.id === rewritePromptId)
    if (!selectedPrompt || !rewriteIds.length) return
    const ids = rewriteIds
    await Promise.all(ids.map(id => saveArticleRewrite(id, 'rewriting', '', selectedPrompt.name)))
    setRewriteCache(value => ({ ...value, ...Object.fromEntries(ids.map(id => [id, { status: 'rewriting' }])) }))
    setItems(value => value.map(article => ids.includes(article.id) ? { ...article, status: 'rewriting' } : article))
    window.setTimeout(() => {
      setItems(value => value.map(article => ids.includes(article.id) ? { ...article, status: 'done', rewritten: selectedPrompt.content.replaceAll('{content}', field(article, 'content')), promptVersion: selectedPrompt.name } : article))
      setRewriteCache(value => ({ ...value, ...Object.fromEntries(ids.map(id => [id, { status: 'done', promptVersion: selectedPrompt.name }])) }))
      void Promise.all(ids.map(id => {
        const article = rewriteSource[id] ?? items.find(item => item.id === id)
        return saveArticleRewrite(id, 'done', selectedPrompt.content.replaceAll('{content}', article ? field(article, 'content') : ''), selectedPrompt.name)
      }))
    }, 1200)
    setSelected([])
    setRewriteIds([])
    toastMsg(`已提交 ${ids.length} 篇仿写 · ${selectedPrompt.name}`)
  }

  const remove = async () => {
    if (!deleting.length || !await deleteArticles(deleting)) return
    const removedCurrentPage = items.every(article => deleting.includes(article.id))
    setDeleting([]); setDetailId(null)
    if (removedCurrentPage && page > 1) setPage(page - 1)
    else await load()
  }

  const allChecked = visibleItems.length > 0 && visibleItems.every(article => selected.includes(article.id))

  return <div className="space-y-4">
    <FilterBar actions={<><Button variant="outline" disabled={!selected.length} onClick={() => setDeleting(selected)}><Trash2 className="size-3.5" /> 批量删除{selected.length ? ` (${selected.length})` : ''}</Button><Button variant="outline" disabled={!selected.length} onClick={() => requestRewrite(selected)}><Sparkles className="size-3.5" /> 仿写选中{selected.length ? ` (${selected.length})` : ''}</Button><Button variant="primary" disabled={!total || loadingAll} onClick={() => void requestRewriteAll()}>{loadingAll ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} 全部仿写</Button></>}>
      <FilterField label="采集站点" className="w-44"><Select value={site} onChange={value => { setSite(value); setPage(1) }} placeholder="全部站点" options={sites.map(item => ({ value: item.id, label: item.name }))} /></FilterField>
      <FilterField label="仿写状态" className="w-36"><Select value={rewriteStatus} onChange={value => { setRewriteStatus(value); setSelected([]) }} options={[{ value: 'all', label: '全部状态' }, { value: 'raw', label: '待仿写' }, { value: 'rewriting', label: '仿写中' }, { value: 'done', label: '已仿写' }]} /></FilterField>
      <FilterField label="关键词" className="min-w-[280px] flex-1"><form className="flex gap-2" onSubmit={event => { event.preventDefault(); setQuery(keyword.trim()); setPage(1) }}><div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-line bg-white px-3"><Search className="size-3.5 text-mute" /><input value={keyword} onChange={event => setKeyword(event.target.value)} placeholder="标题、包名、厂商或地址" className="min-w-0 flex-1 text-[13px] outline-none placeholder:text-[#b0b4ba]" /></div><Button variant="outline">查询</Button></form></FilterField>
    </FilterBar>

    {error && <div className="rounded-lg border border-[#f2c6c2] bg-[#fff8f7] px-3 py-2 text-[12.5px] text-[#c93a32]">加载失败：{error} <button className="ml-2 text-brand" onClick={() => void load()}>重试</button></div>}
    <Card className="overflow-hidden">
      <div className="crawler-table-scroll">
        <table className="crawler-data-table table-fixed"><thead className="border-b border-line bg-[#fafbfc]"><tr>
          <Th className="crawler-table-select w-12 bg-[#fafbfc]"><input type="checkbox" checked={allChecked} onChange={event => setSelected(event.target.checked ? visibleItems.map(article => article.id) : [])} className="accent-brand" /></Th>
          {orderedColumns.map(({ key, label }) => <Th key={key} className={key === 'siteName' ? 'w-[130px]' : key === 'collectedAt' ? 'w-[150px]' : columnWidth[key]}>{label}</Th>)}
          <Th className="crawler-table-actions w-[160px] bg-[#fafbfc] text-right">操作</Th>
        </tr></thead><tbody className="divide-y divide-line">{!loading && visibleItems.map(article => <tr key={article.id} className="hover:bg-[#fafbfc]">
          <Td className="crawler-table-select bg-white"><input type="checkbox" checked={selected.includes(article.id)} onChange={event => setSelected(event.target.checked ? [...selected, article.id] : selected.filter(id => id !== article.id))} className="accent-brand" /></Td>
          {orderedColumns.map(({ key }) => {
            if (key === 'siteName') return <Td key={key}><div className="truncate" title={siteName(article.siteId)}>{siteName(article.siteId)}</div></Td>
            if (key === 'collectedAt') return <Td key={key}><span className="text-[12px] text-mute">{article.time}</span></Td>
            const value = key === 'apptitle' ? field(article, 'apptitle') || field(article, 'apkname') : field(article, key)
            if (key === 'apptitle') return <Td key={key}><div className="flex items-center gap-2"><div className="min-w-0 flex-1 truncate font-medium" title={value}>{value || '—'}</div><Badge tone={article.status === 'done' ? 'green' : article.status === 'rewriting' ? 'blue' : 'gray'} dot>{article.status === 'done' ? '已仿写' : article.status === 'rewriting' ? '仿写中' : '待仿写'}</Badge></div></Td>
            if (key === 'thumb') return <Td key={key}>{value ? <button onClick={() => setPreview({ urls: images(article), index: 0 })} className="overflow-hidden rounded-lg border border-line bg-[#f5f6f7]"><img src={value} className="size-12 object-cover" /></button> : <span className="flex size-12 items-center justify-center rounded-lg border border-dashed border-line text-mute"><ImageIcon className="size-4" /></span>}</Td>
            if (key === 'photos') {
              const gallery = galleryImages(article); const all = images(article); const offset = field(article, 'thumb') ? 1 : 0
              return <Td key={key}><div className="flex items-center gap-1.5">{gallery.slice(0, 3).map((url, index) => <button key={url} onClick={() => setPreview({ urls: all, index: index + offset })} className="overflow-hidden rounded-md border border-line bg-[#f5f6f7]"><img src={url} className="size-12 object-cover" /></button>)}{gallery.length ? <span className="shrink-0 text-[12px] text-mute">共 {gallery.length} 张</span> : <span className="text-mute">—</span>}</div></Td>
            }
            if (key === 'contenturl') return <Td key={key}><a href={value || article.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-brand" title={value || article.sourceUrl}>{value || article.sourceUrl}<ExternalLink className="size-3 shrink-0" /></a></Td>
            return <Td key={key}><div className="truncate" title={value}>{value || '—'}</div></Td>
          })}
          <Td className="crawler-table-actions bg-white text-right"><div className="flex justify-end gap-1"><Button variant="outline" className="h-7 px-2" onClick={() => requestRewrite([article.id])}><Sparkles className="size-3.5" /> {article.status === 'done' ? '重新仿写' : '仿写'}</Button><Button variant="ghost" className="h-7 px-2" onClick={() => setDetailId(article.id)}><Eye className="size-3.5" /> 详情</Button><Button variant="ghost" className="h-7 px-2 text-[#c93a32]" onClick={() => setDeleting([article.id])}><Trash2 className="size-3.5" /> 删除</Button></div></Td>
        </tr>)}</tbody></table>
      </div>
      {loading && <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-brand" /></div>}
      {!loading && !visibleItems.length && <Empty text="当前查询条件下暂无数据" />}
      {!loading && total > 0 && <div className="border-t border-line px-4 py-3"><Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1) }} /></div>}
    </Card>

    <Drawer open={!!current} onClose={() => setDetailId(null)} width={980} title={current?.title ?? ''} footer={current && <><Button variant="outline" onClick={() => setDeleting([current.id])}><Trash2 className="size-3.5" /> 删除</Button><Button variant="primary" onClick={() => requestRewrite([current.id])}><Sparkles className="size-3.5" /> 开始仿写</Button></>}>
      {current && <div className="space-y-4">
        <div><div className="mb-2 text-[12.5px] text-mute">缩略图与介绍组图 · 共 {images(current).length} 张</div><div className="flex flex-wrap gap-2">{images(current).map((url, index) => <button key={url} onClick={() => setPreview({ urls: images(current), index })} className="overflow-hidden rounded-lg border border-line bg-[#f5f6f7]"><img src={url} className="h-24 w-36 object-cover" /><span className="block py-1 text-[11px] text-mute">{index === 0 && field(current, 'thumb') ? '缩略图' : `组图 ${index - (field(current, 'thumb') ? 0 : -1)}`}</span></button>)}</div></div>
        <Card className="overflow-hidden"><div className="grid grid-cols-2">{Object.entries(current.fields).map(([key, value]) => <div key={key} className={cx('min-w-0 border-b border-r border-line p-3', key === 'content' && 'col-span-2')}><div className="text-[11.5px] text-mute">{labels.get(key) ?? key}{key === 'content' ? '（TEXT）' : ''}</div><div className={cx('mt-1 break-all text-[13px] leading-relaxed', key === 'content' && 'max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-[#fafbfc] p-3 font-mono')}>{Array.isArray(value) ? value.join(', ') : value || '—'}</div></div>)}</div></Card>
        <a href={current.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12.5px] text-brand">打开原始页面 <ExternalLink className="size-3" /></a>
        <Card><div className="border-b border-line px-4 py-2.5 text-[12.5px] font-medium text-brand">仿写结果</div><div className="min-h-28 p-4 text-[13.5px] leading-[1.85] whitespace-pre-wrap">{current.rewritten || '尚未仿写'}</div></Card>
      </div>}
    </Drawer>

    <Modal open={rewriteIds.length > 0} onClose={() => setRewriteIds([])} width={980} title={rewriteIds.length > 1 ? `批量仿写（${rewriteIds.length} 篇）` : '内容仿写'} footer={<><Button variant="outline" onClick={() => setRewriteIds([])}>取消</Button><Button variant="primary" disabled={!rewritePromptId} onClick={() => void rewrite()}><Sparkles className="size-3.5" /> 确定</Button></>}>
      <div className="grid min-h-[460px] grid-cols-[300px_1fr] gap-4">
        <Card className="self-start overflow-hidden">
          <CardHead title="仿写提示词" desc="选择本次仿写使用的提示词" />
          <div className="p-1.5">
            {prompts.map(item => {
              const selectedPrompt = item.id === rewritePromptId
              return <button key={item.id} type="button" onClick={() => setRewritePromptId(item.id)} className={cx('w-full rounded-lg px-3 py-2.5 text-left', selectedPrompt ? 'bg-[#f0f3ff]' : 'hover:bg-[#f7f7f8]')}>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.name}</span>
                  {item.id === activePrompt && <Badge tone="blue">当前使用</Badge>}
                  {selectedPrompt && <Check className="size-3.5 shrink-0 text-brand" />}
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-mute">{item.note || '暂无说明'}</div>
              </button>
            })}
          </div>
        </Card>
        <Card className="self-start overflow-hidden">
          <CardHead title={`提示词配置 · ${prompts.find(item => item.id === rewritePromptId)?.name ?? ''}`} desc="配置内容只读，切换左侧提示词可查看对应内容" />
          <div className="space-y-4 p-5">
            <Field label="模板名称"><Input value={prompts.find(item => item.id === rewritePromptId)?.name ?? ''} disabled /></Field>
            <Field label="提示词内容" hint="确定后会用采集数据的 content 字段替换 {content}">
              <textarea readOnly rows={14} value={prompts.find(item => item.id === rewritePromptId)?.content ?? ''} className="h-auto w-full resize-none rounded-lg border border-line bg-[#f6f7f9] px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink outline-none" />
            </Field>
            <Field label="说明"><Input value={prompts.find(item => item.id === rewritePromptId)?.note || '暂无说明'} disabled /></Field>
          </div>
        </Card>
      </div>
    </Modal>
    {preview && <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1115]/90" onClick={() => setPreview(null)}>
      <div className="flex items-center justify-between px-6 py-4 text-white" onClick={event => event.stopPropagation()}><span className="text-[13px]">图片预览</span><div className="flex items-center gap-4"><span className="text-[12.5px] text-white/70">{preview.index + 1} / {preview.urls.length}</span><button onClick={() => setPreview(null)} className="rounded-md p-1.5 hover:bg-white/10"><X className="size-4" /></button></div></div>
      <div className="relative flex flex-1 items-center justify-center px-20 pb-6"><button onClick={event => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index - 1 + value.urls.length) % value.urls.length })) }} className="absolute left-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronLeft className="size-5" /></button><img src={preview.urls[preview.index]} onClick={event => event.stopPropagation()} className="max-h-[calc(100vh-180px)] max-w-full rounded-lg object-contain" /><button onClick={event => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index + 1) % value.urls.length })) }} className="absolute right-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronRight className="size-5" /></button></div>
      <div className="flex justify-center gap-2 pb-5" style={{ overflowX: 'auto' }} onClick={event => event.stopPropagation()}>{preview.urls.map((url, index) => <button key={url} onClick={() => setPreview({ ...preview, index })} className={`size-12 shrink-0 overflow-hidden rounded-md border-2 ${index === preview.index ? 'border-white' : 'border-transparent opacity-50'}`}><img src={url} className="size-full object-cover" /></button>)}</div>
    </div>}
    <Modal open={deleting.length > 0} onClose={() => setDeleting([])} title="删除采集数据" width={420} footer={<><Button variant="outline" onClick={() => setDeleting([])}>取消</Button><Button variant="danger" onClick={() => void remove()}><Trash2 className="size-3.5" /> 确认删除</Button></>}><p className="text-[13.5px] leading-relaxed text-[#4b4f56]">确定删除选中的 {deleting.length} 条采集数据吗？对应的本地缩略图和介绍组图也会删除；图片删除失败不会影响内容记录删除。</p></Modal>
  </div>
}
