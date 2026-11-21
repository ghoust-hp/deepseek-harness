// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useState } from 'react'
import type { ArticleSyncStatus } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { Sparkles, Eye, Loader2, Search, ExternalLink, Trash2, ChevronLeft, ChevronRight, ImageIcon, X } from 'lucide-react'
import { DestructiveDialog, Card, Badge, Button, Select, Drawer, Modal, Th, Td, Empty, Field, Textarea, FilterBar, FilterField, Input, Pagination, cx } from '../ui.tsx'
import { LocalResourceImage } from '../LocalResourceImage.tsx'
import { useStore, FIXED_DETAIL_FIELD_META, type Article } from '../store.tsx'

const labels = new Map(FIXED_DETAIL_FIELD_META)
const columnWidth: Record<string, string> = {
  title: 'w-[320px]', seokeyword: 'w-[260px]', apptitle: 'w-[220px]', thumb: 'w-[88px]', keywords: 'w-[180px]',
  contenturl: 'w-[260px]', apkname: 'w-[180px]', apkpgname: 'w-[220px]', md5value: 'w-[260px]', product: 'w-[200px]',
  version: 'w-[120px]', filesize: 'w-[100px]', byteType: 'w-[90px]', bah: 'w-[180px]', catType: 'w-[130px]', photos: 'w-[250px]', content: 'crawler-content-preview',
}
const leadingKeys = ['thumb', 'apptitle', 'title', 'version', 'filesize', 'photos'] as const
const orderedColumns = [
  ...leadingKeys.map(key => ({ key, label: key === 'apptitle' ? '软件名' : labels.get(key) ?? key })),
  { key: 'siteName', label: '站点名' },
  ...FIXED_DETAIL_FIELD_META.filter(([key]) => key !== 'link' && !leadingKeys.includes(key as typeof leadingKeys[number])).map(([key, label]) => ({ key, label })),
  { key: 'collectedAt', label: '采集时间' },
]
const field = (article: Article, key: string) => {
  const value = article.fields[key]
  return Array.isArray(value) ? value.join(', ') : value ?? ''
}
const galleryImages = (article: Article) => [...new Set(field(article, 'photos').split(',').map(value => value.trim()).filter(Boolean))]
const unsynced: ArticleSyncStatus = { status: 'unsynced', database: null }

const promptTypes = [{ value: 'software', label: '软件' }, { value: 'game', label: '游戏' }] as const
type ContentType = typeof promptTypes[number]['value']

const articleType = (article: Article): ContentType | undefined => {
  const value = article.fields.contentType
  return value === 'software' || value === 'game' ? value : undefined
}

type ImagePreview = { readonly detailUrl: string; readonly urls: readonly string[]; readonly index: number }

export default function Rewrite() {
  const { resources, sites, siteName, prompts, toastMsg, loadArticlesPage, loadArticleSyncStatus, rewriteArticle, deleteArticles } = useStore()
  const imageIds = new Map<string, string>()
  for (const resource of resources) {
    if (resource.kind !== 'image') continue
    const key = JSON.stringify([resource.detailUrl, resource.url])
    if (!imageIds.has(key)) imageIds.set(key, resource.id)
  }
  const imageId = (detailUrl: string, url: string) => imageIds.get(JSON.stringify([detailUrl, url]))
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
  const [rewritePrompts, setRewritePrompts] = useState<Record<ContentType, string>>({ software: '', game: '' })
  const [savingRewrite, setSavingRewrite] = useState(false)
  const [rewriteError, setRewriteError] = useState('')
  const [rewriteProgress, setRewriteProgress] = useState(0)
  const [loadingAll, setLoadingAll] = useState(false)
  const [rewriteCache, setRewriteCache] = useState<Record<string, Partial<Article>>>({})
  const [rewriteSource, setRewriteSource] = useState<Record<string, Article>>({})
  const [statusPool, setStatusPool] = useState<Article[]>([])
  const current = items.find(article => article.id === detailId)
  const [syncDetails, setSyncDetails] = useState<{ articleId: string; outcome: ArticleSyncStatus } | null>(null)
  const syncOutcome = syncDetails?.articleId === detailId ? syncDetails?.outcome : undefined
  const thumbnail = current ? field(current, 'thumb') : ''
  const gallery = current ? galleryImages(current) : []
  useEffect(() => {
    if (!detailId) return
    let cancelled = false
    setSyncDetails(null)
    void loadArticleSyncStatus(detailId).then(result => {
      if (!cancelled) setSyncDetails({ articleId: detailId, outcome: result.ok ? result.value : unsynced })
    })
    return () => { cancelled = true }
  }, [detailId])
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

  const openRewrite = (targets: Article[]) => {
    if (!targets.length) return
    setRewriteSource(Object.fromEntries(targets.map(article => [article.id, article])))
    setRewriteIds(targets.map(article => article.id))
    setRewriteError('')
    setRewritePrompts({ software: '', game: '' })
  }
  const requestRewrite = (ids: string[]) => {
    const available = new Map([...statusPool, ...items].map(article => [article.id, article]))
    openRewrite(ids.flatMap(id => {
      const article = available.get(id)
      return article ? [article] : []
    }))
  }
  const requestRewriteAll = async () => {
    if (!total) return
    if (rewriteStatus !== 'all') { openRewrite(statusPool); return }
    setLoadingAll(true)
    const result = await loadArticlesPage(1, total, site, query)
    setLoadingAll(false)
    if (!result.ok) { toastMsg(`加载全部数据失败：${result.message}`, 'error'); return }
    openRewrite(result.items.map(article => ({ ...article, ...rewriteCache[article.id] })))
  }
  const targets = rewriteIds.map(id => rewriteSource[id])
  const selectedTypes = promptTypes.filter(({ value }) => rewritePrompts[value] !== '')
  const promptFor = (article: Article) => {
    const type = articleType(article) ?? (selectedTypes.length === 1 ? selectedTypes[0]?.value : undefined)
    return type ? prompts.find(prompt => prompt.type === type && prompt.id === rewritePrompts[type]) : undefined
  }
  const ambiguous = selectedTypes.length === 2 && targets.some(article => !articleType(article))
  const rewrite = async () => {
    if (savingRewrite || !targets.length || !targets.every(promptFor)) return
    setSavingRewrite(true)
    setRewriteError('')
    setRewriteProgress(0)
    try {
      const completed: Record<string, Partial<Article>> = {}
      const failures: string[] = []
      for (const [index, article] of targets.entries()) {
        setRewriteProgress(index + 1)
        const prompt = promptFor(article)
        if (!prompt) continue
        const result = await rewriteArticle(article.id, prompt.id, prompt.type)
        if (result.ok) {
          const { status, rewritten, promptVersion } = result.article
          completed[article.id] = { status, rewritten, promptVersion }
        } else {
          failures.push(`${article.title}：${result.message}`)
        }
      }
      setItems(value => value.map(article => ({ ...article, ...completed[article.id] })))
      setStatusPool(value => value.map(article => ({ ...article, ...completed[article.id] })))
      setRewriteCache(value => ({ ...value, ...completed }))
      const count = Object.keys(completed).length
      if (count) toastMsg(`已保存 ${count} 条仿写结果`)
      setSelected(ids => ids.filter(id => !completed[id]))
      setRewriteIds(ids => ids.filter(id => !completed[id]))
      setRewriteError(failures.join('\n'))
    } catch (error) {
      setRewriteError(error instanceof Error ? error.message : String(error))
    } finally {
      setSavingRewrite(false)
    }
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
            if (key === 'thumb') return <Td key={key}>{value ? <button onClick={() => setPreview({ detailUrl: article.sourceUrl, urls: [value], index: 0 })} className="overflow-hidden rounded-lg border border-line bg-[#f5f6f7]"><LocalResourceImage id={imageId(article.sourceUrl, value)} alt="缩略图" className="size-12 object-cover" /></button> : <span className="flex size-12 items-center justify-center rounded-lg border border-dashed border-line text-mute"><ImageIcon className="size-4" /></span>}</Td>
            if (key === 'photos') {
              const gallery = galleryImages(article)
              return <Td key={key}><div className="flex items-center gap-1.5">{gallery.slice(0, 3).map((url, index) => <button key={url} onClick={() => setPreview({ detailUrl: article.sourceUrl, urls: gallery, index })} className="overflow-hidden rounded-md border border-line bg-[#f5f6f7]"><LocalResourceImage id={imageId(article.sourceUrl, url)} alt="介绍组图" className="size-12 object-cover" /></button>)}{gallery.length ? <span className="shrink-0 text-[12px] text-mute">共 {gallery.length} 张</span> : <span className="text-mute">—</span>}</div></Td>
            }
            if (key === 'content') {
              const characters = Array.from(value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
              const preview = characters.slice(0, 24).join('') + (characters.length > 24 ? '…' : '')
              return <Td key={key}><div className="crawler-content-preview truncate">{preview || '—'}</div></Td>
            }
            if (key === 'contenturl') return <Td key={key}><a href={value || article.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-brand" title={value || article.sourceUrl}>{value || article.sourceUrl}<ExternalLink className="size-3 shrink-0" /></a></Td>
            return <Td key={key}><div className="truncate" title={value}>{value || '—'}</div></Td>
          })}
          <Td className="crawler-table-actions bg-white text-right"><div className="flex justify-end gap-1"><Button variant="outline" className="h-7 px-2" onClick={() => requestRewrite([article.id])}><Sparkles className="size-3.5" /> {article.status === 'done' ? '重新仿写' : '仿写'}</Button><Button variant="ghost" className="h-7 px-2" onClick={() => setDetailId(article.id)}><Eye className="size-3.5" /> 详情</Button><Button variant="ghost" className="h-7 px-2 text-[#c93a32]" onClick={() => setDeleting([article.id])}><Trash2 className="size-3.5" /> 删除</Button></div></Td>
        </tr>)}</tbody></table>
      </div>
      {loading && <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-brand" /></div>}
      {!loading && !visibleItems.length && <Empty text="当前查询条件下暂无数据" />}
      {total > 0 && <div className="border-t border-line px-4 py-3"><Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1) }} /></div>}
    </Card>

    <Drawer open={!!current} onClose={() => setDetailId(null)} width={1100} fixedBody title={current?.title ?? ''} footer={current && <Button variant="primary" onClick={() => requestRewrite([current.id])}><Sparkles className="size-3.5" /> 开始仿写</Button>}>
      {current && <div className="crawler-rewrite-detail">
        <Card className="crawler-rewrite-summary scroll-thin">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="text-[14px] font-medium">基本信息</h3>
            <div className="flex flex-wrap gap-2">
              <Badge tone={current.status === 'done' ? 'green' : current.status === 'rewriting' ? 'blue' : 'gray'}>
                {current.status === 'done' ? '已仿写' : current.status === 'rewriting' ? '仿写中' : '未仿写'}
              </Badge>
              {syncOutcome && <Badge tone={syncOutcome.status === 'succeeded' ? 'green' : syncOutcome.status === 'failed' ? 'red' : 'gray'}>
                {syncOutcome.status === 'succeeded' ? '同步成功' : syncOutcome.status === 'failed' ? '同步失败' : '未同步'}
              </Badge>}
            </div>
          </div>
          <div className="space-y-3 px-4 py-3">
            <dl className="crawler-rewrite-meta">
              {[
                ['采集站点', siteName(current.siteId)],
                ['采集时间', current.time],
                ['同步数据库', syncOutcome?.database],
                ['内容类型', promptTypes.find(type => type.value === articleType(current))?.label],
                ...Object.entries(current.fields)
                  .filter(([key]) => !['content', 'thumb', 'photos', 'link', 'contenturl', 'sourceUrl', 'contentType'].includes(key))
                  .flatMap(([key]) => key === 'catType'
                    ? [[labels.get(key) ?? key, field(current, key)], ['原始地址', current.sourceUrl]]
                    : [[labels.get(key) ?? key, field(current, key)]]),
                ...(!Object.hasOwn(current.fields, 'catType') ? [['原始地址', current.sourceUrl]] : []),
              ].map(([label, value], index) => <div key={index} className={label === '原始地址' ? 'crawler-rewrite-source' : 'min-w-0'}>
                <dt className="text-[13px] font-medium text-ink">{label}</dt>
                <dd className="truncate text-[13px]" title={value || undefined}>{label === '原始地址'
                  ? <a href={current.sourceUrl} target="_blank" rel="noreferrer" className="text-brand hover:underline">{current.sourceUrl}</a>
                  : value || '—'}</dd>
              </div>)}
            </dl>
            {(thumbnail || gallery.length > 0) && <div className="crawler-rewrite-media">
              {thumbnail && <div className="crawler-rewrite-media-thumbnail">
                <span className="text-[13px] font-medium text-ink">缩略图</span>
                <button type="button" onClick={() => setPreview({ detailUrl: current.sourceUrl, urls: [thumbnail], index: 0 })} className="overflow-hidden rounded-md border border-line">
                  <LocalResourceImage id={imageId(current.sourceUrl, thumbnail)} alt="软件或游戏缩略图" className="crawler-rewrite-thumbnail" />
                </button>
              </div>}
              {gallery.length > 0 && <div className="crawler-rewrite-media-gallery">
                <span className="text-[13px] font-medium text-ink">介绍组图</span>
                <div className="crawler-rewrite-gallery-strip scroll-thin">
                  {gallery.map((url, index) => <button key={url} type="button" onClick={() => setPreview({ detailUrl: current.sourceUrl, urls: gallery, index })} className="shrink-0 overflow-hidden rounded-md border border-line">
                    <LocalResourceImage id={imageId(current.sourceUrl, url)} alt={`介绍组图 ${index + 1}`} className="crawler-rewrite-gallery" />
                  </button>)}
                </div>
              </div>}
            </div>}
          </div>
        </Card>
        <div className="crawler-rewrite-columns">
          {[
            ['原始内容', field(current, 'content'), '暂无原始内容'],
            ['仿写内容', current.rewritten, current.status === 'rewriting' ? '正在仿写…' : '尚未仿写'],
          ].map(([title, content, empty]) => <Card key={title} className="crawler-rewrite-column">
            <h3 className="border-b border-line px-4 py-3 text-[14px] font-medium">{title}</h3>
            <div className={cx('crawler-rewrite-copy scroll-thin', !content && 'text-mute')} tabIndex={0} aria-label={title}>{content || empty}</div>
          </Card>)}
        </div>
      </div>}
    </Drawer>

    <Modal open={rewriteIds.length > 0} onClose={() => { if (!savingRewrite) setRewriteIds([]) }} width={760}
      title={rewriteIds.length > 1 ? `批量仿写（${rewriteIds.length} 篇）` : '内容仿写'}
      footer={<><Button variant="outline" disabled={savingRewrite} onClick={() => setRewriteIds([])}>取消</Button><Button variant="primary" disabled={savingRewrite || !targets.every(promptFor)} onClick={() => void rewrite()}>{savingRewrite ? <><Loader2 className="size-3.5 animate-spin" /> 仿写中 {rewriteProgress}/{targets.length}</> : <><Sparkles className="size-3.5" /> 开始仿写</>}</Button></>}>
      {rewriteError && <p role="alert" className="mb-4 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md border border-line px-3 py-2 text-[13px] text-[#c93a32]">{rewriteError}</p>}
      {ambiguous && <p role="alert" className="mb-3 text-[13px] text-[#c93a32]">选中的数据里有未标类型的旧记录。请只选一种提示词，或分开仿写。</p>}
      <div className="grid grid-cols-2 gap-4">
        {promptTypes.map(({ value, label }) => {
          const available = prompts.filter(prompt => prompt.type === value)
          const selected = available.find(prompt => prompt.id === rewritePrompts[value])
          return <div key={value} className="min-w-0 space-y-3">
            <Field label={`${label}提示词`}>
              <Select disabled={savingRewrite || !available.length} value={selected?.id ?? ''} placeholder={available.length ? '选择提示词' : '暂无可用提示词'}
                options={available.length ? [{ value: '', label: '不选择' }, ...available.map(prompt => ({ value: prompt.id, label: prompt.name }))] : []}
                onChange={id => setRewritePrompts(current => ({ ...current, [value]: id }))} />
            </Field>
            <Field label={`${label}提示词内容`}>
              <Textarea value={selected?.content ?? ''} rows={9} placeholder="选择提示词后显示内容" />
            </Field>
          </div>
        })}
      </div>
    </Modal>
    {preview && <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1115]/90" onClick={() => setPreview(null)}>
      <div className="flex items-center justify-between px-6 py-4 text-white" onClick={event => event.stopPropagation()}><span className="text-[13px]">图片预览</span><div className="flex items-center gap-4"><span className="text-[12.5px] text-white/70">{preview.index + 1} / {preview.urls.length}</span><button onClick={() => setPreview(null)} className="rounded-md p-1.5 hover:bg-white/10"><X className="size-4" /></button></div></div>
      <div className="relative flex flex-1 items-center justify-center px-20 pb-6"><button onClick={event => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index - 1 + value.urls.length) % value.urls.length })) }} className="absolute left-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronLeft className="size-5" /></button><div onClick={event => event.stopPropagation()}><LocalResourceImage id={imageId(preview.detailUrl, preview.urls[preview.index])} alt="图片预览" className="max-h-[calc(100vh-180px)] max-w-full rounded-lg object-contain" /></div><button onClick={event => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index + 1) % value.urls.length })) }} className="absolute right-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronRight className="size-5" /></button></div>
      <div className="flex justify-center gap-2 pb-5" style={{ overflowX: 'auto' }} onClick={event => event.stopPropagation()}>{preview.urls.map((url, index) => <button key={url} onClick={() => setPreview({ ...preview, index })} className={`size-12 shrink-0 overflow-hidden rounded-md border-2 ${index === preview.index ? 'border-white' : 'border-transparent opacity-50'}`}><LocalResourceImage id={imageId(preview.detailUrl, url)} alt="预览缩略图" className="size-full object-cover" /></button>)}</div>
    </div>}
    <DestructiveDialog open={deleting.length > 0} onClose={() => setDeleting([])} title="删除采集数据" onConfirm={remove}><p>确定删除选中的 {deleting.length} 条采集数据吗？对应的本地缩略图和介绍组图也会删除；图片删除失败不会影响内容记录删除。</p></DestructiveDialog>
  </div>
}
