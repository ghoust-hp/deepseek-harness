/** Resolve body images against saved resources for local previews and MySQL publication. */
import { load } from 'cheerio'
import { siteCrawlerResourceImageUrl, type ArticleRecord, type ResourceRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { RepositoryError } from './errors.ts'

function sourceKey(value: string, pageUrl: string): string {
  const url = URL.parse(value, pageUrl)
  if (!url) return value
  url.hash = ''
  return url.href
}

function imageResources(article: ArticleRecord, resources: readonly ResourceRecord[]): Map<string, ResourceRecord> {
  const result = new Map<string, ResourceRecord>()
  for (const resource of resources) {
    if (resource.kind !== 'image' || resource.siteId !== article.siteId || resource.detailUrl !== article.sourceUrl) continue
    const key = sourceKey(resource.sourceUrl, article.sourceUrl)
    if (!result.has(key)) result.set(key, resource)
    result.set(siteCrawlerResourceImageUrl(resource.id), resource)
  }
  return result
}

/** Resolve only the gallery entries, preserving the source rule's order.
 * @param article - Article containing the photos property.
 * @param resources - Downloaded images in newest-first order.
 * @returns One resource for each configured gallery entry.
 */
export function orderedGallery(article: ArticleRecord, resources: readonly ResourceRecord[]): ResourceRecord[] {
  const photos = article.fields.photos
  const entries = typeof photos === 'string' ? photos.split(',') : photos ?? []
  const images = imageResources(article, resources)
  return entries.map(value => value.trim()).filter(Boolean).map(value => {
    const image = images.get(value) ?? images.get(sourceKey(value, article.sourceUrl))
    if (!image) throw new RepositoryError('missing-record', '组图缺少本地采集文件：' + value)
    return image
  })
}

function rewriteImages(html: string, pageUrl: string, images: ReadonlyMap<string, ResourceRecord>, resolve: (image: ResourceRecord | undefined) => string | undefined): string {
  if (!/<img\b/iu.test(html)) return html
  const $ = load(html, null, false)
  let changed = false
  $('img').each((_, element) => {
    const image = $(element)
    const source = (image.attr('data-src')?.trim() || image.attr('src')?.trim())
    if (!source || /^data:image\//iu.test(source)) return
    const fallback = image.attr('src')?.trim()
    const resource = images.get(source) ?? images.get(sourceKey(source, pageUrl))
      ?? (fallback ? images.get(fallback) ?? images.get(sourceKey(fallback, pageUrl)) : undefined)
    const local = resolve(resource)
    if (!local) return
    if (image.attr('src') !== local || image.is('[data-src], [srcset], [data-srcset]')) {
      image.attr('src', local).removeAttr('data-src').removeAttr('srcset').removeAttr('data-srcset')
      changed = true
    }
    const alternatives = image.parent('picture').children('source')
    if (alternatives.length) {
      alternatives.remove()
      changed = true
    }
  })
  return changed ? $.html() : html
}

/**
 * @param article - An article with original or rewritten HTML.
 * @param resources - Saved images ordered from latest to earliest.
 * @returns The article with downloaded body images linked to the authenticated preview.
 */
export function localizeArticleImages(article: ArticleRecord, resources: readonly ResourceRecord[]): ArticleRecord {
  const images = imageResources(article, resources)
  if (!images.size) return article
  const localize = (html: string) => rewriteImages(html, article.sourceUrl, images, image => image && siteCrawlerResourceImageUrl(image.id))
  const content = article.fields.content
  return {
    ...article,
    fields: content === undefined ? article.fields : { ...article.fields, content: typeof content === 'string' ? localize(content) : content.map(localize) },
    rewrittenContent: localize(article.rewrittenContent),
  }
}

/**
 * @param path - Saved relative resource path, usually <site>/pics/<year>/<month-day>/<filename>.
 * @param origin - Image origin configured on the target database.
 * @returns The target site's public address for the saved path.
 */
export function publishedImageUrl(path: string, origin: string): string {
  const segments = path.split(/[/\\]/u)
  const relative = segments[1] === 'pics' ? segments.slice(2) : segments
  return `${new URL(origin).origin}/uploadfile/${relative.map(encodeURIComponent).join('/')}`
}

/**
 * @param html - The configured original or rewritten body field.
 * @param article - Article owning the downloaded images.
 * @param resources - Saved images ordered from latest to earliest.
 * @param origin - Image origin configured on the target database.
 * @returns HTML with public addresses for downloaded images.
 * @throws When a linked image is unavailable or the target has no image origin.
 */
export function publishArticleImages(html: string, article: ArticleRecord, resources: readonly ResourceRecord[], origin: string | undefined): string {
  return rewriteImages(html, article.sourceUrl, imageResources(article, resources), (image) => {
    if (!image) throw new RepositoryError('missing-record', '正文中的图片没有对应的本地采集文件，请检查正文和图片采集结果')
    if (!origin) throw new RepositoryError('invalid-transition', '请在目标数据源配置图片域名后再同步正文图片')
    return publishedImageUrl(image.relativePath, origin)
  })
}
