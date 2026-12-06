/** The collected-article columns in task details. */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { ArticleContent, ArticleGallery, ArticleThumbnail, articleField, articleGallery, articleSize } from './article-table.tsx'
import { ArticleText, LocalApkPath } from './ArticleText.tsx'
import css from './TaskArticleTable.module.css'
import { type Resource, type Article } from './store.tsx'
import { Td, Th } from './ui.tsx'

const columns = [
  ['articleAppName', css.appName], ['articleThumb', css.thumbnail], ['articlePackageName', css.packageName],
  ['articleSeoTitle', css.seoTitle], ['articleVersion', css.version], ['articleSize', css.size],
  ['articleGallery', css.gallery], ['articleContent', css.content], ['rewriteSourceUrl', css.seoTitle], ['articleCollectedAt', css.collectedAt],
] as const

/**
 * @param props.articles - current task's filtered article page.
 * @param props.resources - downloaded images and packages for this page.
 * @param props.showYyb - show the matched download address for this task.
 * @param props.t - localized column names and image descriptions.
 * @returns a compact article table with full content available on demand.
 */
export function TaskArticleTable({ articles, resources, t, showYyb = false }: PropsLocale<'siteCrawler'> & {
  readonly showYyb?: boolean
  readonly articles: readonly Article[]
  readonly resources: readonly Resource[]
}) {
  const imageId = (detailUrl: string, url: string) =>
    resources.find(resource => resource.kind === 'image' && resource.detailUrl === detailUrl && resource.url === url)?.id
  const withDownload = showYyb || articles.some(article => !!articleField(article, 'downloadUrl'))
  return <div className={`crawler-table-scroll scroll-thin ${css.scroll}`}>
    <table className={`crawler-data-table ${css.table}`}>
      <colgroup>{columns.map(([key, width]) => <col key={key} className={width} />)}{withDownload && <><col className={css.seoTitle} /><col className={css.seoTitle} /><col className={css.seoTitle} /></>}</colgroup>
      <thead className={css.headers}><tr>
        {columns.map(([key]) => <Th key={key}>{t(key)}</Th>)}{withDownload && <><Th>{t('downloadUrl')}</Th><Th>{t('apkStatus')}</Th><Th>{t('apkLocalPath')}</Th></>}
      </tr></thead>
      <tbody className="divide-y divide-line">{articles.map(article => {
        const appName = articleField(article, 'apptitle')
        const seoTitle = articleField(article, 'title')
        const thumb = articleField(article, 'thumb')
        const download = articleField(article, 'downloadUrl')
        const localApk = download ? resources.find(resource => resource.kind === 'apk' && resource.siteId === article.siteId && resource.detailUrl === article.sourceUrl && resource.url === download) : undefined
        const gallery = articleGallery(article)
        const content = articleField(article, 'content')
        const imagesFailed = article.images?.filter(image => image.status === 'failed').length ?? 0
        return <tr key={article.id}>
          <Td><ArticleText value={appName} href={article.sourceUrl} className="font-medium" copyField="articleAppName" t={t} /></Td>
          <Td><ArticleThumbnail url={thumb} id={imageId(article.sourceUrl, thumb)} alt={t('articleThumb')} /></Td>
          <Td><ArticleText value={articleField(article, 'apkpgname')} copyField="articlePackageName" t={t} /></Td>
          <Td><ArticleText value={seoTitle} t={t} /></Td>
          <Td><ArticleText value={articleField(article, 'version')} t={t} /></Td>
          <Td><ArticleText value={articleSize(article)} t={t} /></Td>
          <Td>
            <ArticleGallery urls={gallery} imageId={url => imageId(article.sourceUrl, url)} alt={t('articleGallery')} count={t('articleGalleryCount', { count: gallery.length })} />
            {imagesFailed > 0 && <div className="mt-0.5 text-[12px] text-[#c93a32]">{t('taskImageFailed', { count: imagesFailed })}</div>}
          </Td>
          <Td>
            {article.collectionStatus === 'filtered' ? <ArticleText value={[t('articleFiltered'), article.filterReason].filter(Boolean).join(' · ')} t={t} /> : article.collectionStatus === 'failed' ? <ArticleText className="crawler-content-preview text-[#c93a32]" value={article.collectionError || t('articleCollectionFailed')} t={t} />
              : <ArticleContent html={content} description={articleField(article, 'description')} pageUrl={article.sourceUrl} t={t} />}
          </Td>
          <Td><ArticleText value={article.sourceUrl} href={article.sourceUrl} showExternalIcon t={t} /></Td>
          <Td className="text-[12px] text-mute">{article.time}</Td>
          {withDownload && <><Td><ArticleText value={download} {...(/^https?:\/\//i.test(download) ? { href: download } : {})} copyField="downloadUrl" t={t} /></Td><Td>{t(article.downloadStatus === 'failed' ? 'apkFailed' : article.downloadStatus === 'done' || localApk ? 'apkDone' : 'apkNone')}</Td><Td><LocalApkPath resource={localApk} t={t} /></Td></>}
        </tr>
      })}</tbody>
    </table>
  </div>
}
