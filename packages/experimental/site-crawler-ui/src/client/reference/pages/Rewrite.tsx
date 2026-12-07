// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useId, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { articleCollectionReadiness, type ArticleSyncStatus } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { Sparkles, Eye, Loader2, Trash2, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { DestructiveDialog, Card, Badge, Button, Select, Drawer, Modal, Th, Td, Empty, Field, Textarea, FilterBar, FilterField, Input, Pagination, cx } from '../ui.tsx'
import { ContentViews } from '../ContentPreview.tsx'
import { LocalResourceImage } from '../LocalResourceImage.tsx'
import { ArticleContent, ArticleGallery, ArticleThumbnail, articleField as field, articleGallery as galleryImages, articleSize } from '../article-table.tsx'
import { ArticleText, LocalApkPath, copyArticleField } from '../ArticleText.tsx'
import { useStore, FIXED_DETAIL_FIELD_META, type Article } from '../store.tsx'

const labels = new Map(FIXED_DETAIL_FIELD_META)
const orderedColumns = [
  ['thumb', 'articleThumb', 'w-[88px]'], ['apptitle', 'articleAppName', 'w-[220px]'], ['catType', 'rewriteCategory', 'w-[130px]'],
  ['title', 'articleSeoTitle', 'w-[320px]'], ['seokeyword', 'rewriteSeoKeywords', 'w-[260px]'], ['keywords', 'rewriteTags', 'w-[180px]'],
  ['version', 'rewriteVersion', 'w-[120px]'], ['filesize', 'articleSize', 'w-[100px]'], ['content', 'rewriteCollectedContent', 'crawler-content-preview'],
  ['photos', 'articleGallery', 'w-[250px]'], ['apkname', 'rewriteSoftwareName', 'w-[180px]'], ['apkpgname', 'articlePackageName', 'w-[220px]'],
  ['md5value', 'rewriteMd5', 'w-[260px]'], ['product', 'rewriteVendor', 'w-[200px]'], ['bah', 'rewriteFilingNumber', 'w-[180px]'],
  ['sourceUrl', 'rewriteSourceUrl', 'w-[260px]'], ['siteName', 'rewriteSiteName', 'w-[130px]'], ['collectedAt', 'articleCollectedAt', 'w-[150px]'],
] as const
const unsynced: ArticleSyncStatus = { status: 'unsynced', database: null }
const defaultFilters = { site: '', keyword: '', contentStatus: 'collected', rewriteStatus: 'all' }

const promptTypes = [{ value: 'software', label: '软件' }, { value: 'game', label: '游戏' }] as const
type ContentType = typeof promptTypes[number]['value']

type RewriteTarget = Pick<Article, 'id' | 'title' | 'fields'>
const articleType = (article: RewriteTarget): ContentType | undefined => {
  const value = article.fields.contentType
  return value === 'software' || value === 'game' ? value : undefined
}

type ImagePreview = { readonly detailUrl: string; readonly urls: readonly string[]; readonly index: number }

function canRewriteArticle(article: Article): boolean {
  return articleCollectionReadiness(article) === 'ready'
}

function RewriteStatus({ article, t, dot }: PropsLocale<'siteCrawler'> & { article: Article; dot?: boolean }) {
  const readiness = articleCollectionReadiness(article)
  if (readiness !== 'ready') {
    const labels = {
      filtered: 'articleFiltered', 'content-failed': 'articleCollectionFailed', 'missing-content': 'rewriteMissingContent',
      'images-failed': 'taskImagesFailed', 'images-pending': 'taskImagesPending',
    } as const
    return <Badge tone={readiness === 'images-pending' ? 'amber' : 'red'} dot={dot}>{t(labels[readiness])}</Badge>
  }
  return <Badge tone={article.status === 'done' ? 'green' : article.status === 'rewriting' ? 'blue' : 'gray'} dot={dot}>
    {t(article.status === 'done' ? 'rewriteQueryDone' : article.status === 'rewriting' ? 'rewriteQueryActive' : 'rewriteQueryPending')}
  </Badge>
}

export default function Rewrite({ t }: PropsLocale<'siteCrawler'>) {
  const [resources, setResources] = useState<ReturnType<typeof useStore>['resources']>([])
  const { sites, siteName, prompts, toastMsg, loadArticlesPage, loadArticleSyncStatus, rewriteArticle, deleteArticles } = useStore()
  const imageIds = new Map<string, string>()
  for (const resource of resources) {
    if (resource.kind !== 'image') continue
    const key = JSON.stringify([resource.detailUrl, resource.url])
    if (!imageIds.has(key)) imageIds.set(key, resource.id)
  }
  const imageId = (detailUrl: string, url: string) => imageIds.get(JSON.stringify([detailUrl, url]))
  const [items, setItems] = useState<Article[]>([])
  const filterId = useId()
  const [filters, setFilters] = useState(defaultFilters)
  const [query, setQuery] = useState(defaultFilters)
  const [refreshCount, setRefreshCount] = useState(0)
  const { rewriteStatus } = query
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
  const [rewriteSource, setRewriteSource] = useState<Record<string, RewriteTarget>>({})
  const current = items.find(article => article.id === detailId)
  const [syncDetails, setSyncDetails] = useState<{ articleId: string; outcome: ArticleSyncStatus } | null>(null)
  const syncOutcome = syncDetails?.articleId === detailId ? syncDetails?.outcome : undefined
  const downloadUrl = current ? field(current, 'downloadUrl') : ''
  const localApk = current && resources.find(resource => resource.kind === 'apk' && resource.siteId === current.siteId &&
    resource.detailUrl === current.sourceUrl && (!downloadUrl || resource.url === downloadUrl) &&
    (!current.runId || current.runId === resource.runId))
  const apkDownloaded = current?.downloadStatus === 'done' || (!current?.downloadStatus && Boolean(localApk))
  const thumbnail = current ? field(current, 'thumb') : ''
  const gallery = current ? galleryImages(current) : []
  useEffect(() => {
    if (!detailId) return
    let cancelled = false
    setSyncDetails(null)
    void loadArticleSyncStatus(detailId).then((result) => {
      if (!cancelled) setSyncDetails({ articleId: detailId, outcome: result.ok ? result.value : unsynced })
    })
    return () => { cancelled = true }
  }, [detailId])
  const visibleItems = rewriteStatus === 'all' ? items : items.filter(article => article.status === rewriteStatus)

  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    void loadArticlesPage(page, pageSize, query.site, query.keyword, query.contentStatus, rewriteStatus).then(result => {
      if (!current) return
      if (!result.ok) { setError(result.message); return }
      const hydrated = result.items.map(article => ({ ...article, ...rewriteCache[article.id] }))
      setResources(result.resources)
      setItems(hydrated)
      setTotal(result.total)
      setSelected([])
    }).catch((failure: unknown) => {
      if (current) setError(failure instanceof Error ? failure.message : String(failure))
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [page, pageSize, query, refreshCount])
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

  const openRewrite = (targets: RewriteTarget[]) => {
    if (!targets.length) {
      toastMsg(t('rewriteNoReadyArticles'), 'warning')
      return
    }
    setRewriteSource(Object.fromEntries(targets.map(article => [article.id, article])))
    setRewriteIds(targets.map(article => article.id))
    setRewriteError('')
    const defaults = { software: '', game: '' }
    for (const article of targets) {
      const type = articleType(article)
      if (type) defaults[type] = prompts.find(prompt => prompt.type === type && prompt.isDefault)?.id ?? ''
    }
    setRewritePrompts(defaults)
  }
  const requestRewrite = (ids: string[]) => {
    const available = new Map(items.map(article => [article.id, article]))
    openRewrite(ids.flatMap((id) => {
      const article = available.get(id)
      return article && canRewriteArticle(article) ? [article] : []
    }))
  }
  const requestRewriteAll = async () => {
    if (!total || loading || error) return
    setLoadingAll(true)
    try {
      const targets = new Map<string, RewriteTarget>()
      const batchSize = 200
      for (let number = 1; ; number++) {
        const result = await loadArticlesPage(number, batchSize, query.site, query.keyword, query.contentStatus, rewriteStatus)
        if (!result.ok) { toastMsg(`加载全部数据失败：${result.message}`, 'error'); return }
        for (const article of result.items) {
          if (!canRewriteArticle(article)) continue
          const type = articleType(article)
          targets.set(article.id, { id: article.id, title: article.title, fields: type ? { contentType: type } : {} })
        }
        if (number * batchSize >= result.total || !result.items.length) break
      }
      openRewrite([...targets.values()])
    } catch (error) {
      toastMsg(error instanceof Error ? error.message : String(error), 'error')
    } finally { setLoadingAll(false) }
  }
  const targets = rewriteIds.map(id => rewriteSource[id])
  const selectedTypes = promptTypes.filter(({ value }) => rewritePrompts[value] !== '')
  const promptFor = (article: RewriteTarget) => {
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
      setRefreshCount(count => count + 1)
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
    else setRefreshCount(count => count + 1)
  }

  const applyQuery = (next: typeof defaultFilters) => {
    setQuery({ ...next, keyword: next.keyword.trim() })
    setPage(1)
    setSelected([])
  }
  const allChecked = visibleItems.length > 0 && visibleItems.every(article => selected.includes(article.id))
  const selectedRewriteIds = visibleItems.filter(article => canRewriteArticle(article) && selected.includes(article.id)).map(article => article.id)

  return <div className="space-y-4">
    <FilterBar t={t} onQuery={() => applyQuery(filters)}
      onReset={() => { setFilters(defaultFilters); applyQuery(defaultFilters) }}
      actions={<>
        <Button variant="outline" disabled={!selected.length} onClick={() => setDeleting(selected)}><Trash2 className="size-3.5" /> 批量删除{selected.length ? ` (${selected.length})` : ''}</Button>
        <Button variant="outline" disabled={!selectedRewriteIds.length} onClick={() => requestRewrite(selectedRewriteIds)}><Sparkles className="size-3.5" /> 仿写选中{selectedRewriteIds.length ? ` (${selectedRewriteIds.length})` : ''}</Button>
        <Button variant="primary" disabled={!total || loading || loadingAll || !!error} onClick={() => void requestRewriteAll()}>{loadingAll ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} 全部仿写</Button>
      </>}>
      <FilterField label={t('querySite')} htmlFor={`${filterId}-site`} className="w-44">
        <Select id={`${filterId}-site`} value={filters.site} onChange={site => setFilters({ ...filters, site })}
          placeholder={t('queryAllSites')} options={sites.map(item => ({ value: item.id, label: item.name }))} />
      </FilterField>
      <FilterField label={t('taskDetailsContentStatus')} htmlFor={`${filterId}-content-status`} className="w-44">
        <Select id={`${filterId}-content-status`} value={filters.contentStatus} onChange={contentStatus => setFilters({ ...filters, contentStatus })} options={[
          { value: 'all', label: t('taskDetailsAll') }, { value: 'collected', label: t('taskDetailsCollected') },
          { value: 'filtered', label: t('articleFiltered') }, { value: 'failed', label: t('articleCollectionFailed') },
        ]} />
      </FilterField>
      <FilterField label={t('rewriteQueryStatus')} htmlFor={`${filterId}-status`} className="w-36">
        <Select id={`${filterId}-status`} value={filters.rewriteStatus} onChange={rewriteStatus => setFilters({ ...filters, rewriteStatus })} options={[
          { value: 'all', label: t('queryAllStatuses') }, { value: 'raw', label: t('rewriteQueryPending') },
          { value: 'rewriting', label: t('rewriteQueryActive') }, { value: 'done', label: t('rewriteQueryDone') },
        ]} />
      </FilterField>
      <FilterField label={t('keyword')} htmlFor={`${filterId}-keyword`} className="w-64 max-w-full">
        <Input id={`${filterId}-keyword`} value={filters.keyword} onChange={keyword => setFilters({ ...filters, keyword })}
          placeholder={t('rewriteQueryPlaceholder')} />
      </FilterField>
    </FilterBar>

    {error && <div className="rounded-lg border border-[#f2c6c2] bg-[#fff8f7] px-3 py-2 text-[12.5px] text-[#c93a32]">加载失败：{error} <button className="ml-2 text-brand" onClick={() => setRefreshCount(count => count + 1)}>重试</button></div>}
    <Card className="overflow-hidden">
      <div className="crawler-table-scroll">
        <table className="crawler-data-table table-fixed"><thead className="border-b border-line bg-[#fafbfc]"><tr>
          <Th className="crawler-table-select w-12 bg-[#fafbfc]"><input type="checkbox" checked={allChecked} onChange={event => setSelected(event.target.checked ? visibleItems.map(article => article.id) : [])} className="accent-brand" /></Th>
          {orderedColumns.map(([key, label, width]) => <Th key={key} className={width}>{t(label)}</Th>)}
          <Th className="crawler-table-actions w-[160px] bg-[#fafbfc] text-right">操作</Th>
        </tr></thead><tbody className="divide-y divide-line">{!loading && visibleItems.map(article => <tr key={article.id} className="hover:bg-[#fafbfc]">
          <Td className="crawler-table-select bg-white"><input type="checkbox" checked={selected.includes(article.id)} onChange={event => setSelected(event.target.checked ? [...selected, article.id] : selected.filter(id => id !== article.id))} className="accent-brand" /></Td>
          {orderedColumns.map(([key]) => {
            if (key === 'siteName') {
              const name = sites.find(site => site.id === article.siteId)?.name.trim()
              return <Td key={key}><ArticleText value={name ?? ''} t={t} /></Td>
            }
            if (key === 'collectedAt') return <Td key={key}><span className="text-[12px] text-mute">{article.time || '-'}</span></Td>
            const value = key === 'filesize' ? articleSize(article) : field(article, key)
            if (key === 'apptitle') return <Td key={key}><div className="flex items-center gap-2">
              <ArticleText value={value} className="min-w-0 flex-1 font-medium" copyField="articleAppName" t={t} />
              <RewriteStatus article={article} t={t} dot />
            </div></Td>
            if (key === 'thumb') return <Td key={key}><ArticleThumbnail url={value} id={imageId(article.sourceUrl, value)} alt={t('articleThumb')} onOpen={() => setPreview({ detailUrl: article.sourceUrl, urls: [value], index: 0 })} /></Td>
            if (key === 'photos') {
              const gallery = galleryImages(article)
              return <Td key={key}><ArticleGallery urls={gallery} imageId={url => imageId(article.sourceUrl, url)} alt={t('articleGallery')} count={t('articleGalleryCount', { count: gallery.length })} onOpen={index => setPreview({ detailUrl: article.sourceUrl, urls: gallery, index })} /></Td>
            }
            if (key === 'content') return <Td key={key}><ArticleContent html={value} pageUrl={article.sourceUrl} t={t} /></Td>
            if (key === 'sourceUrl') {
              const source = value || article.sourceUrl.trim()
              return <Td key={key}><ArticleText value={source} href={source} showExternalIcon className="text-brand" t={t} /></Td>
            }
            return <Td key={key}><ArticleText value={value} copyField={copyArticleField(key)} t={t} /></Td>
          })}
          <Td className="crawler-table-actions bg-white text-right"><div className="flex justify-end gap-1">
            {canRewriteArticle(article) && <Button variant="outline" className="h-7 px-2" onClick={() => requestRewrite([article.id])}><Sparkles className="size-3.5" /> {article.status === 'done' ? '重新仿写' : '仿写'}</Button>}
            <Button variant="ghost" className="h-7 px-2" onClick={() => setDetailId(article.id)}><Eye className="size-3.5" /> 详情</Button>
            <Button variant="ghost" className="h-7 px-2 text-[#c93a32]" onClick={() => setDeleting([article.id])}><Trash2 className="size-3.5" /> 删除</Button>
          </div></Td>
        </tr>)}</tbody></table>
      </div>
      {loading && <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-brand" /></div>}
      {!loading && !visibleItems.length && <Empty text="当前查询条件下暂无数据" />}
      {total > 0 && <div className="border-t border-line px-4 py-3"><Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1) }} /></div>}
    </Card>

    <Drawer open={!!current} onClose={() => setDetailId(null)} width={1100} fixedBody title={current?.title ?? ''} footer={current && canRewriteArticle(current) && <Button variant="primary" onClick={() => requestRewrite([current.id])}><Sparkles className="size-3.5" /> 开始仿写</Button>}>
      {current && <div className="crawler-rewrite-detail">
        <Card className="crawler-rewrite-summary scroll-thin">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="text-[14px] font-medium">基本信息</h3>
            <div className="flex flex-wrap gap-2">
              <Badge tone={apkDownloaded ? 'green' : 'gray'}>{t(apkDownloaded ? 'apkDone' : 'apkNone')}</Badge>
              <RewriteStatus article={current} t={t} />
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
                  .filter(([key]) => !['content', 'thumb', 'photos', 'link', 'contenturl', 'sourceUrl', 'contentType', 'downloadUrl'].includes(key))
                  .flatMap(([key]) => key === 'catType'
                    ? [[labels.get(key) ?? key, field(current, key), key], ['原始地址', current.sourceUrl]]
                    : [[labels.get(key) ?? key, field(current, key), key]]),
                ...(!Object.hasOwn(current.fields, 'catType') ? [['原始地址', current.sourceUrl]] : []),
              ].map(([label, value, fieldKey], index) => <div key={index} className={label === '原始地址' ? 'crawler-rewrite-source' : 'min-w-0'}>
                <dt className="text-[13px] font-medium text-ink">{label}</dt>
                <dd className="text-[13px]">{label === '原始地址'
                  ? <ArticleText value={current.sourceUrl} href={current.sourceUrl} className="text-brand hover:underline" t={t} />
                  : <ArticleText value={value ?? ''} copyField={fieldKey ? copyArticleField(fieldKey) : undefined} t={t} />}</dd>
              </div>)}
              <div className="crawler-rewrite-download">
                <dt className="text-[13px] font-medium text-ink">{t('downloadUrl')}</dt>
                <dd className="text-[13px]"><ArticleText value={downloadUrl} href={/^https?:\/\//i.test(downloadUrl) ? downloadUrl : undefined} className="text-brand hover:underline" copyField="downloadUrl" t={t} /></dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[13px] font-medium text-ink">{t('localSoftwarePath')}</dt>
                <dd className="text-[13px]"><LocalApkPath resource={localApk} copyable={false} t={t} /></dd>
              </div>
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
          ].map(([title, content, empty]) => <Card key={current.id + title} className="crawler-rewrite-column">
            <h3 className="border-b border-line px-4 py-3 text-[14px] font-medium">{title}</h3>
            {content ? <ContentViews html={content} pageUrl={current.sourceUrl} allowLocalImages title={title} t={t}
              panelClassName="crawler-rewrite-copy scroll-thin" />
              : <div className="crawler-rewrite-copy text-mute">{empty}</div>}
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
      <div className="relative flex flex-1 items-center justify-center px-20 pb-6"><button onClick={(event) => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index - 1 + value.urls.length) % value.urls.length })) }} className="absolute left-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronLeft className="size-5" /></button><div onClick={event => event.stopPropagation()}><LocalResourceImage id={imageId(preview.detailUrl, preview.urls[preview.index])} alt="图片预览" className="max-h-[calc(100vh-180px)] max-w-full rounded-lg object-contain" /></div><button onClick={(event) => { event.stopPropagation(); setPreview(value => value && ({ ...value, index: (value.index + 1) % value.urls.length })) }} className="absolute right-6 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"><ChevronRight className="size-5" /></button></div>
      <div className="flex justify-center gap-2 pb-5" style={{ overflowX: 'auto' }} onClick={event => event.stopPropagation()}>{preview.urls.map((url, index) => <button key={url} onClick={() => setPreview({ ...preview, index })} className={`size-12 shrink-0 overflow-hidden rounded-md border-2 ${index === preview.index ? 'border-white' : 'border-transparent opacity-50'}`}><LocalResourceImage id={imageId(preview.detailUrl, url)} alt="预览缩略图" className="size-full object-cover" /></button>)}</div>
    </div>}
    <DestructiveDialog open={deleting.length > 0} onClose={() => setDeleting([])} title="删除采集数据" onConfirm={remove}><p>确定删除选中的 {deleting.length} 条采集数据吗？对应的本地缩略图和介绍组图也会删除；图片删除失败不会影响内容记录删除。</p></DestructiveDialog>
  </div>
}
