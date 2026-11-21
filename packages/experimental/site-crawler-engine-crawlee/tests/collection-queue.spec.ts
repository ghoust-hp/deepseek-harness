import { expect, it, vi } from 'vitest'
import { RuleId, SiteId, TaskId, TaskRunId, parseCrawlRule, type EngineArticle } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { CrawleeEngine } from '../src/index.ts'

it('collects two detail pages concurrently and returns image work without downloading in the detail loop', async () => {
  const baseUrl = 'https://93.184.216.34'
  const timestamp = '2026-11-01T00:00:00.000Z'
  const siteId = SiteId('site')
  const taskId = TaskId('task')
  const ruleId = RuleId('rule')
  const runId = TaskRunId('run')
  const bothStarted = Promise.withResolvers<void>()
  let detailRequests = 0
  const requests = vi.fn<typeof fetch>(async input => {
    const path = new URL(String(input)).pathname
    if (path === '/list/1') return new Response('<ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li></ul>')
    if (path !== '/a' && path !== '/b') throw new Error('Image must be queued')
    detailRequests += 1
    if (detailRequests === 2) bothStarted.resolve()
    await bothStarted.promise
    return new Response('<h1>Article</h1><main><p>Original</p><img src="/picture.png"><img src="https://93.184.216.34/picture.png#preview"></main>')
  })
  vi.stubGlobal('fetch', requests)
  const engine = new CrawleeEngine({
    assetRoot: '/tmp', maxRequestsPerMinute: 600, maxRequestRetries: 0,
    navigationTimeoutSeconds: 5, maxHtmlBytes: 8192, maxDownloadBytes: 8192,
  })
  const saved: EngineArticle[] = []
  try {
    await engine.run({
      task: { id: taskId, siteId, listRuleId: ruleId, detailRuleId: ruleId, revision: 0, name: 'Fixture', startPage: 1, endPage: 1, storageRoot: '', status: 'running', collected: 0, total: 0, skipped: 0, createdAt: timestamp, updatedAt: timestamp },
      run: { id: runId, taskId, attempt: 1, status: 'running', startedAt: timestamp, finishedAt: null, failure: null },
      site: { id: siteId, revision: 0, name: 'Fixture', baseUrl, allowedHosts: [], notes: '', enabled: true, createdAt: timestamp, updatedAt: timestamp },
      rule: parseCrawlRule({
        version: 1, mode: 'http',
        list: { urlTemplate: baseUrl + '/list/{page}', itemSelector: 'li', link: { selector: 'a', attribute: 'href', required: true } },
        detail: { sampleUrl: baseUrl + '/a', fields: { title: { selector: 'h1', required: true }, content: { selector: 'main' }, thumb: { selector: 'img', attribute: 'src' }, photos: { selector: 'img', attribute: 'src', multiple: true } } },
      }),
      signal: AbortSignal.timeout(2000),
      shouldSkipArticle: () => false,
      onProgress: async () => {},
      onArticle: async article => { saved.push(article) },
      onResource: async () => { throw new Error('No resources should be written in this run') },
    })
    expect(requests).toHaveBeenCalledTimes(3)
    expect(saved).toHaveLength(2)
    for (const article of saved) {
      expect(article.fields.content).toContain('Original')
      expect(article.fields.photos).toEqual([baseUrl + '/picture.png'])
      expect(article.images).toMatchObject([{ url: baseUrl + '/picture.png', status: 'pending' }])
    }
  } finally {
    bothStarted.resolve()
    vi.unstubAllGlobals()
  }
})
