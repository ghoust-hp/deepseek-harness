import { describe, expect, it } from 'vitest'
import { canTransitionTask, parseCrawlRule, pythonRuleRunRequestSchema, SITE_CRAWLER_CONTRACT_VERSION } from '../src/index.ts'

const validRule = {
  version: SITE_CRAWLER_CONTRACT_VERSION,
  mode: 'auto',
  list: {
    urlTemplate: 'https://downloads.example/apps?page={page}',
    itemSelector: '.app',
    link: { selector: 'a', attribute: 'href', required: true },
  },
  detail: {
    sampleUrl: 'https://downloads.example/apps/example',
    fields: {
      title: { selector: 'h1', required: true },
      download_url: { selector: 'a.download', attribute: 'href', required: true },
    },
  },
} as const

describe('parseCrawlRule', () => {
  it('accepts a declarative HTTP/browser rule', () => {
    expect(parseCrawlRule(validRule)).toMatchObject({ mode: 'auto', detail: { resources: [] } })
  })

  it('accepts the fixed camelCase detail field names', () => {
    const parsed = parseCrawlRule({
      ...validRule,
      detail: {
        ...validRule.detail,
        fields: {
          ...validRule.detail.fields,
          byteType: { selector: 'byteType' },
          catType: { selector: 'catType' },
        },
      },
    })
    expect(parsed.detail.fields).toHaveProperty('byteType')
    expect(parsed.detail.fields).toHaveProperty('catType')
  })

  it('accepts declarative resource selectors without executable hooks', () => {
    expect(parseCrawlRule({
      ...validRule,
      detail: {
        ...validRule.detail,
        resources: [{ kind: 'apk', selector: '.download', attribute: 'href', required: true }],
      },
    }).detail.resources[0]).toMatchObject({ kind: 'apk', pathTemplate: '{siteId}/{runId}/{kind}/{filename}' })
  })

  it('rejects executable or incomplete rules', () => {
    expect(() => parseCrawlRule({ ...validRule, python: 'import os' })).toThrow()
    expect(() => parseCrawlRule({ ...validRule, list: { ...validRule.list, urlTemplate: 'https://downloads.example/apps' } })).toThrow()
  })

  it('rejects non-HTTP detail URLs', () => {
    expect(() => parseCrawlRule({ ...validRule, detail: { ...validRule.detail, sampleUrl: 'file:///etc/passwd' } })).toThrow()
  })
})

describe('task transitions', () => {
  it('permits owned lifecycle transitions and rejects terminal resurrection', () => {
    expect(canTransitionTask('queued', 'running')).toBe(true)
    expect(canTransitionTask('running', 'interrupted')).toBe(true)
    expect(canTransitionTask('interrupted', 'queued')).toBe(true)
    expect(canTransitionTask('completed', 'running')).toBe(false)
    expect(canTransitionTask('cancelled', 'queued')).toBe(false)
  })
})

describe('Python rule runs', () => {
  it('bounds untrusted source and execution time', () => {
    expect(pythonRuleRunRequestSchema.parse({ code: 'print(1)', ruleType: 'list', argument: '1', timeoutMs: 30_000 })).toEqual({
      code: 'print(1)', ruleType: 'list', argument: '1', timeoutMs: 30_000,
    })
    expect(() => pythonRuleRunRequestSchema.parse({ code: 'print(1)', ruleType: 'list', argument: '1', timeoutMs: 61_000 })).toThrow()
    expect(() => pythonRuleRunRequestSchema.parse({ code: 'x'.repeat(256_001), ruleType: 'detail', argument: '', timeoutMs: 30_000 })).toThrow()
  })
})
