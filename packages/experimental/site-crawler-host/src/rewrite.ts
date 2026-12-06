/** Read a completed article rewrite from the configured model stream. */
import { BlockAssembler, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { load } from 'cheerio'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'site-crawler-rewrite': true
    'site-crawler-rule': true
  }
}

/**
 * Assemble text from a successful generation.
 * @param stream - Provider stream for one rewrite.
 * @returns The model's non-empty response text.
 */
export async function generateRewrite(stream: AsyncIterable<StreamChunk>): Promise<string> {
  const assembler = new BlockAssembler()
  let finished = false
  for await (const chunk of stream) {
    if (finished) throw new Error('模型在结束后仍返回数据')
    assembler.push(chunk)
    if (chunk.type !== 'finish') continue
    if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
      throw new Error(chunk.reason.failure.message)
    }
    if (chunk.reason.kind !== 'stop') throw new Error(`模型未完整生成正文（${chunk.reason.kind}）`)
    finished = true
  }
  if (!finished) throw new Error('模型连接提前结束')
  const text = assembler.blocks().flatMap(block => block.type === 'text' ? [block.text] : []).join('').trim()
  if (!text) throw new Error('模型未返回正文')
  return text
}

/**
 * Check that the model returned an article fragment before it can be stored.
 * @param response - Completed article generation.
 * @returns The original fragment with surrounding whitespace removed.
 */
export function validateRewriteHtml(response: string): string {
  const html = response.trim()
  const fragment = load(html, {}, false)
  const roots = fragment.root().contents().toArray()
  if (!html.startsWith('<') || !html.endsWith('>') || /^(?:<!doctype|<html\b|<head\b|<body\b)/im.test(html)
    || /^\s*(?:`{3,}|~{3,})/m.test(html)
    || roots.some(node => node.type === 'text' ? node.data.trim() !== '' : node.type !== 'tag')
    || !fragment.root().text().trim()) {
    throw new Error('仿写结果必须是正文 HTML 片段，请去掉开场说明、结尾说明和 Markdown 代码框后重试')
  }
  return html
}
