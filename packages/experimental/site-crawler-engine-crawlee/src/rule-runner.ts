/** Pure declarative extraction shared by HTTP and browser providers. */
import { load, type CheerioAPI, type Cheerio } from 'cheerio'
import type { AnyNode } from 'domhandler'
import type { CrawlRule } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

type Extracted = string | readonly string[]
type Field = {
  readonly selector: string
  readonly attribute?: string | undefined
  readonly multiple?: boolean | undefined
}

function valueOf($: CheerioAPI, node: Cheerio<AnyNode>, field: Field): Extracted {
  const matches = node.find(field.selector)
  const read = (element: AnyNode): string => {
    const selected = $(element)
    return (field.attribute ? selected.attr(field.attribute) ?? '' : selected.text()).trim()
  }
  return field.multiple ? matches.toArray().map(read).filter(Boolean) : matches.first().toArray().map(read)[0] ?? ''
}

export function extractListHtml(html: string, rule: CrawlRule): readonly Readonly<Record<string, Extracted>>[] {
  const $ = load(html)
  return $(rule.list.itemSelector).toArray().flatMap((element) => {
    const node = $(element)
    const linkValue = valueOf($, node, rule.list.link)
    if (typeof linkValue !== 'string' || !linkValue) return []
    const item: Record<string, Extracted> = { link: linkValue }
    if (rule.list.title) item.title = valueOf($, node, rule.list.title)
    if (rule.list.thumbnail) item.thumbnail = valueOf($, node, rule.list.thumbnail)
    return [item]
  })
}

export function extractDetailHtml(html: string, rule: CrawlRule): Readonly<Record<string, Extracted>> {
  const $ = load(html)
  const root = $.root()
  const result: Record<string, Extracted> = {}
  for (const [name, field] of Object.entries(rule.detail.fields)) {
    const extracted = valueOf($, root, field)
    if (field.required && (typeof extracted === 'string' ? !extracted : extracted.length === 0)) throw new Error(`Required field ${name} was not extracted`)
    result[name] = extracted
  }
  return result
}

export interface ExtractedResource {
  readonly kind: CrawlRule['detail']['resources'][number]['kind']
  readonly url: string
  readonly pathTemplate: string
  readonly required: boolean
}

/** Extract resource URLs from a detail page and enforce required selectors. */
export function extractResourceHtml(html: string, rule: CrawlRule): readonly ExtractedResource[] {
  const $ = load(html)
  const root = $.root()
  return rule.detail.resources.flatMap((resource) => {
    const extracted = valueOf($, root, resource)
    const urls = typeof extracted === 'string' ? [extracted].filter(Boolean) : extracted
    if (resource.required && urls.length === 0) throw new Error(`Required ${resource.kind} resource was not extracted`)
    return urls.map(url => ({ kind: resource.kind, url, pathTemplate: resource.pathTemplate, required: resource.required }))
  })
}
