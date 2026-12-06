import { expect, it } from 'vitest'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { generateRewrite } from '../src/rewrite.ts'

async function* response(text: string, finish: 'stop' | 'max-tokens'): AsyncIterable<StreamChunk> {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: { kind: finish } }
}

it('returns completed model text', async () => {
  await expect(generateRewrite(response('  Rewritten article  ', 'stop'))).resolves.toBe('Rewritten article')
})

it('rejects missing or truncated model text', async () => {
  await expect(generateRewrite(response(' ', 'stop'))).rejects.toThrow('模型未返回正文')
  await expect(generateRewrite(response('Partial article', 'max-tokens'))).rejects.toThrow('模型未完整生成正文')
})
