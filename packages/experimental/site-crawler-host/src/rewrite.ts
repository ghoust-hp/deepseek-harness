/** Read a completed article rewrite from the configured model stream. */
import { BlockAssembler, type StreamChunk } from '@deepseek-ai/dsh-llm'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'site-crawler-rewrite': true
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
