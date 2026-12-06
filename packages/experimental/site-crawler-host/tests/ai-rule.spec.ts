import { describe, expect, it } from 'vitest'
import { SiteId, type AiRuleRequest, type AiRuleSample } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { aiRulePrompt, exportAiPython, parseAiExtraction, verifyAiExtraction } from '../src/ai-rule.ts'

const request: AiRuleRequest = {
  siteId: SiteId('fixture'), draft: { kind: 'api', url: 'https://example.com/?page={page}' },
  action: 'repair', issue: '使用主列表的正式标题',
  extraction: { kind: 'json', items: ['result'], title: ['caption'], url: ['href'] },
}

describe('AI crawler rule', () => {
  it('includes user feedback, the previous recipe, and failing evidence in a repair', () => {
    const sample = { body: '{"result":[]}', url: 'https://example.com/?page=1' }
    expect(JSON.parse(aiRulePrompt(request, [sample], undefined, '第二页没有新链接').split('\n').at(-1)!)).toEqual({
      rule: request.draft,
      userIssue: request.issue,
      previousRecipe: request.extraction,
      feedback: '第二页没有新链接',
      samples: [sample],
    })
  })

  it('rejects executable model responses and recipes for the wrong page kind', () => {
    expect(() => parseAiExtraction('import os', 'api')).toThrow()
    expect(() => parseAiExtraction(JSON.stringify(request.extraction), 'detail')).toThrow('与页面类型不匹配')
    expect(exportAiPython(parseAiExtraction(JSON.stringify(request.extraction), 'api'), request.draft, 'https://example.com/')).toContain('def at_path(value, path):')
  })

  it('rejects duplicate pagination and returns samples from both distinct pages', () => {
    const extraction = parseAiExtraction(JSON.stringify(request.extraction), 'api')
    const first = { body: 'title one', url: 'https://example.com/one' }
    const second = { body: 'title two', url: 'https://example.com/two' }
    const extract = (_recipe: typeof extraction, sample: AiRuleSample) => [{ title: sample.body, url: sample.url }]
    expect(() => verifyAiExtraction([first, first], extraction, extract)).toThrow('第二页没有新的详情链接')
    expect(verifyAiExtraction([first, second], extraction, extract)).toEqual([
      { title: first.body, url: first.url, page: 1 }, { title: second.body, url: second.url, page: 2 },
    ])
  })
})
