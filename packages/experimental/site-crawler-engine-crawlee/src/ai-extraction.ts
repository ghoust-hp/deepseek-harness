/** Extract fields from documents using a validated AI-generated recipe. */
import { load } from 'cheerio'
import type { Cheerio } from 'cheerio'
import type { AnyNode } from 'domhandler'
import { detailFieldNames, type AiExtraction, type AiRuleSample, type DetailSourceFields } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

type Field = Extract<AiExtraction, { kind: 'detail' }>['fields'][string]

function readField(root: Cheerio<AnyNode>, field: Field): string {
  const matches = root.find(field.selector)
  return (field.multiple ? matches : matches.first()).map((_index, element) => {
    const node = field.exclude ? root._make(element).clone() : root._make(element)
    if (field.exclude) node.find(field.exclude).remove()
    switch (field.read) {
      case 'attribute': return node.attr(field.attribute ?? '')?.trim() ?? ''
      case 'html': return node.html()?.trim() ?? ''
      case 'text': return node.text().trim()
    }
  }).get().filter(Boolean).join(',')
}

function atPath(value: unknown, path: readonly (string | number)[]): unknown {
  for (const key of path) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined
    value = (value as Record<string | number, unknown>)[key]
  }
  return value
}

/** @param extraction - validated recipe. @param sample - downloaded document. @returns list entries with HTTP URLs. */
export function extractAiList(extraction: Exclude<AiExtraction, { kind: 'detail' }>, sample: AiRuleSample) {
  if (sample.page === 1 && extraction.firstPage) extraction = { kind: 'list', ...extraction.firstPage }
  let rows: readonly { title: unknown; url: unknown }[]
  if (extraction.kind === 'json') {
    const items = atPath(JSON.parse(sample.body), extraction.items)
    if (!Array.isArray(items)) throw new Error('列表提取路径没有匹配到数组')
    rows = items.map(item => ({ title: atPath(item, extraction.title), url: atPath(item, extraction.url) }))
  } else {
    const $ = load(sample.body)
    rows = $(extraction.items).toArray().map(item => ({ title: readField($(item), extraction.title), url: readField($(item), extraction.url) }))
  }
  const results = new Map<string, { title: string; url: string }>()
  for (const row of rows) {
    if (typeof row.title !== 'string' || !row.title.trim() || typeof row.url !== 'string' || !row.url.trim()) continue
    const url = URL.parse(row.url.trim(), sample.url)
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue
    url.hash = ''
    results.set(url.href, { title: row.title.trim(), url: url.href })
  }
  if (!results.size) throw new Error('没有提取到同时包含标题和详情地址的条目')
  return [...results.values()]
}

/** @param extraction - validated recipe. @param sample - downloaded HTML. @returns normalized detail fields. */
export function extractAiDetail(extraction: Extract<AiExtraction, { kind: 'detail' }>, sample: AiRuleSample): DetailSourceFields {
  const root = load(sample.body).root()
  const fields = Object.fromEntries(detailFieldNames.map(name => {
    const field = extraction.fields[name]
    return [name, field ? readField(root, field) : '']
  })) as DetailSourceFields
  if (!fields.title || !fields.content) throw new Error('详情页缺少标题或正文')
  return fields
}
