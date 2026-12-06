/** Text and image cells shared by crawler article lists. */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { ArticleText } from './ArticleText.tsx'
import { ContentPreview } from './ContentPreview.tsx'
import { LocalResourceImage } from './LocalResourceImage.tsx'
import type { Article } from './store.tsx'

/**
 * @param article - collected article.
 * @param key - collected field name.
 * @returns the display value.
 */
export function articleField(article: Article, key: string): string {
  const value = article.fields[key]
  return typeof value === 'string' ? (key === 'content' ? value : value.trim()) : value?.map(item => item.trim()).filter(Boolean).join(', ') ?? ''
}

/** @param article - collected article. @returns the size with its unit when stored separately. */
export function articleSize(article: Article): string {
  const size = articleField(article, 'filesize')
  const unit = articleField(article, 'byteType')
  return unit && /^\d+(?:\.\d+)?$/u.test(size) ? `${size} ${unit}` : size
}

/** @param article - collected article. @returns distinct gallery URLs in source order. */
export function articleGallery(article: Article): string[] {
  return [...new Set(articleField(article, 'photos').split(',').map(value => value.trim()).filter(Boolean))]
}

/**
 * @param props.html - the collected HTML body.
 * @param props.pageUrl - article address for relative images.
 * @param props.description - a plain-text excerpt when the body is unavailable.
 * @param props.t - preview labels.
 * @returns a compact excerpt that opens the formatted body when available.
 */
export function ArticleContent({ html, pageUrl, description, t }: PropsLocale<'siteCrawler'> & {
  html: string; pageUrl: string; description?: string
}) {
  const excerpt = (html.trim() ? html : description ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return <div className="crawler-content-preview truncate">
    {html.trim() ? <ContentPreview html={html} pageUrl={pageUrl} label={excerpt} allowLocalImages t={t} /> : <ArticleText value={excerpt} t={t} />}
  </div>
}

/**
 * @param props.url - the article's thumbnail address when present.
 * @param props.id - corresponding downloaded resource ID.
 * @param props.alt - localized thumbnail description.
 * @param props.onOpen - optional action to open the full-size image.
 * @returns a thumbnail or the shared empty-image treatment.
 */
export function ArticleThumbnail({ url, id, alt, onOpen }: { url: string; id: string | undefined; alt: string; onOpen?: () => void }) {
  if (!url) return <span className="text-mute">-</span>
  const className = 'inline-flex overflow-hidden rounded-lg border border-line bg-[#f5f6f7]'
  const image = <LocalResourceImage id={id} alt={alt} className="size-12 object-cover" />
  return onOpen ? <button type="button" onClick={onOpen} className={className}>{image}</button> : <span className={className}>{image}</span>
}

/**
 * @param props.urls - ordered gallery addresses.
 * @param props.imageId - resolve a downloaded image by address.
 * @param props.alt - localized image description.
 * @param props.count - localized total count.
 * @param props.onOpen - optional action to open the image at its gallery index.
 * @returns up to three gallery thumbnails and the total.
 */
export function ArticleGallery({ urls, imageId, alt, count, onOpen }: {
  urls: readonly string[]; imageId: (url: string) => string | undefined; alt: string; count: string; onOpen?: (index: number) => void
}) {
  if (!urls.length) return <span className="text-mute">-</span>
  const className = 'inline-flex overflow-hidden rounded-md border border-line bg-[#f5f6f7]'
  return <div className="flex items-center gap-1.5">
    {urls.slice(0, 3).map((url, index) => {
      const image = <LocalResourceImage id={imageId(url)} alt={alt} className="size-12 object-cover" />
      return onOpen ? <button key={url} type="button" onClick={() => onOpen(index)} className={className}>{image}</button>
        : <span key={url} className={className}>{image}</span>
    })}
    <span className="shrink-0 text-[12px] text-mute">{count}</span>
  </div>
}
