import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, vi } from 'vitest'
import { RuleId, SiteId, TaskId, TaskRunId, parseCrawlRule, type EngineArticle, type EngineArticleFailure } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { CrawleeEngine } from '../src/index.ts'

const requestPath = (input: RequestInfo | URL): string => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(url).pathname
}

it('records one failed detail page and keeps collecting the remaining items', async () => {
  const baseUrl = 'https://93.184.216.34'
  const timestamp = '2026-11-01T00:00:00.000Z'
  const siteId = SiteId('site')
  const taskId = TaskId('task')
  const ruleId = RuleId('rule')
  const runId = TaskRunId('run')
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
    const path = requestPath(input)
    if (path === '/list/1') return new Response('<ul><li><a href="/ok">OK</a></li><li><a href="/broken">Broken</a></li></ul>')
    if (path === '/ok') return new Response('<h1>Working</h1><main><p>Collected</p></main>')
    return new Response('missing', { status: 500 })
  }))
  const engine = new CrawleeEngine({
    assetRoot: '/tmp', maxRequestsPerMinute: 600, maxRequestRetries: 0,
    navigationTimeoutSeconds: 5, maxHtmlBytes: 8192, maxDownloadBytes: 8192,
  })
  const saved: EngineArticle[] = []
  const failed: EngineArticleFailure[] = []
  try {
    await engine.run({
      task: { id: taskId, siteId, listRuleId: ruleId, detailRuleId: ruleId, revision: 0, name: 'Fixture', startPage: 1, endPage: 1, storageRoot: '', status: 'running', collected: 0, total: 0, skipped: 0, createdAt: timestamp, updatedAt: timestamp },
      run: { id: runId, taskId, attempt: 1, status: 'running', startedAt: timestamp, finishedAt: null, failure: null },
      site: { id: siteId, revision: 0, name: 'Fixture', baseUrl, allowedHosts: [], notes: '', enabled: true, createdAt: timestamp, updatedAt: timestamp },
      rule: parseCrawlRule({
        version: 1, mode: 'http',
        list: { urlTemplate: baseUrl + '/list/{page}', itemSelector: 'li', link: { selector: 'a', attribute: 'href', required: true } },
        detail: { sampleUrl: baseUrl + '/ok', fields: { title: { selector: 'h1', required: true }, content: { selector: 'main' } } },
      }),
      signal: AbortSignal.timeout(2000),
      shouldSkipArticle: () => false,
      onProgress: async () => {},
      onArticle: async (article) => { saved.push(article) },
      onArticleFailure: async (failure) => { failed.push(failure) },
      onResource: async () => {},
    })
    expect(saved.map(article => article.title)).toEqual(['Working'])
    expect(failed).toEqual([{ sourceUrl: baseUrl + '/broken', title: baseUrl + '/broken', error: 'Navigation failed with HTTP 500' }])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('collects two detail pages concurrently and returns image work without downloading in the detail loop', async () => {
  const baseUrl = 'https://93.184.216.34'
  const timestamp = '2026-11-01T00:00:00.000Z'
  const siteId = SiteId('site')
  const taskId = TaskId('task')
  const ruleId = RuleId('rule')
  const runId = TaskRunId('run')
  const bothStarted = Promise.withResolvers<undefined>()
  let detailRequests = 0
  const requests = vi.fn<typeof fetch>(async (input) => {
    const path = requestPath(input)
    if (path === '/list/1') return new Response('<ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li></ul>')
    if (path !== '/a' && path !== '/b') throw new Error('Image must be queued')
    detailRequests += 1
    if (detailRequests === 2) bothStarted.resolve(undefined)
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
        list: { urlTemplate: baseUrl + '/list/{page}', itemSelector: 'li', link: { selector: 'a', attribute: 'href', required: true }, title: { selector: 'a' } },
        detail: { sampleUrl: baseUrl + '/a', fields: { title: { selector: 'h1', required: true }, content: { selector: 'main' }, thumb: { selector: 'img', attribute: 'src' }, photos: { selector: 'img', attribute: 'src', multiple: true } } },
      }),
      signal: AbortSignal.timeout(2000),
      shouldSkipArticle: () => false,
      onProgress: async () => {},
      onArticle: async (article) => { saved.push(article) },
      onArticleFailure: async () => { throw new Error('No detail failure is expected') },
      onResource: async () => { throw new Error('No resources should be written in this run') },
    })
    expect(requests).toHaveBeenCalledTimes(3)
    expect(saved).toHaveLength(2)
    for (const article of saved) {
      expect(article.fields.title).toBe('Article')
      expect(article.fields.content).toContain('Original')
      expect(article.fields.photos).toEqual([baseUrl + '/picture.png'])
      expect(article.images).toMatchObject([{ url: baseUrl + '/picture.png', status: 'pending' }])
    }
  } finally {
    bothStarted.resolve(undefined)
    vi.unstubAllGlobals()
  }
})

it.each(['api', 'address', 'python'] as const)('runs %s list and detail extractors when processing a saved rule', async (pagination) => {
  const baseUrl = 'https://93.184.216.34'
  const timestamp = '2026-11-01T00:00:00.000Z'
  const siteId = SiteId('ai-site')
  const taskId = TaskId('ai-task')
  const ruleId = RuleId('ai-rule')
  const runId = TaskRunId('ai-run')
  const engine = new CrawleeEngine({
    assetRoot: '/tmp', maxRequestsPerMinute: 600, maxRequestRetries: 0,
    navigationTimeoutSeconds: 5, maxHtmlBytes: 8192, maxDownloadBytes: 8192,
  })
  const site = { id: siteId, revision: 0, name: 'Fixture', baseUrl, allowedHosts: [], notes: '', enabled: true, createdAt: timestamp, updatedAt: timestamp }
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
    const path = requestPath(input)
    if (path === '/list/1' || path === '/list/2') {
      const target = path === '/list/1' ? '/detail/one' : '/detail/two'
      if (pagination !== 'api') return new Response(`<article><a href="${target}">List title</a></article>`)
      return Response.json({ payload: { cards: [{ caption: 'List title', target }] } })
    }
    return new Response('<h1>Detail title</h1><main><p>Original</p><img src="/picture.png"></main>')
  }))
  const saved: EngineArticle[] = []
  try {
    const rule = parseCrawlRule({
      version: 1, mode: 'http',
      list: { urlTemplate: baseUrl + '/list/{page}', itemSelector: '__list_rule__', link: { selector: 'url', required: true } },
      detail: { sampleUrl: baseUrl + '/detail/one', fields: { title: { selector: 'unused', required: true } } },
      aiExtraction: pagination !== 'api'
        ? { kind: 'list', items: 'article', title: { selector: 'a', read: 'text' }, url: { selector: 'a', read: 'attribute', attribute: 'href' } }
        : { kind: 'json', items: ['payload', 'cards'], title: ['caption'], url: ['target'] },
    })
    const samples = await engine.sampleAiRule(site, { kind: pagination === 'python' ? 'address' : pagination, url: rule.list.urlTemplate }, {
      requestTimeoutSeconds: 5, softwareDownloadTimeoutSeconds: 300, requestIntervalSeconds: -1, detailConcurrency: 0, imageConcurrency: 0,
    }, AbortSignal.timeout(2000))
    expect(samples.map(sample => sample.url)).toEqual([baseUrl + '/list/1', baseUrl + '/list/2'])
    await engine.run({
      task: { id: taskId, siteId, listRuleId: ruleId, detailRuleId: ruleId, revision: 0, name: 'Fixture', startPage: 1, endPage: 2, storageRoot: '', status: 'running', collected: 0, total: 0, skipped: 0, createdAt: timestamp, updatedAt: timestamp },
      run: { id: runId, taskId, attempt: 1, status: 'running', startedAt: timestamp, finishedAt: null, failure: null },
      site, rule, signal: AbortSignal.timeout(2000), requestIntervalSeconds: -1,
      detailAiExtraction: { kind: 'detail', fields: { title: { selector: 'h1', read: 'text' }, content: { selector: 'main', read: 'html' } } },
      ...(pagination === 'python' ? {
        extractListWithPython: async ({ body, url }: { body: string; url: string }) => {
          const target = url.endsWith('/1') ? '/detail/one' : '/detail/two'
          expect(body).toContain(target)
          return [{ title: 'Python list title', url: new URL(target, url).href }]
        },
        extractDetailWithPython: async ({ body }: { body: string }) => {
          expect(body).toContain('Detail title')
          return { title: 'Python detail title', content: '<p>Original</p><img src="/picture.png">' }
        },
      } : {}),
      shouldSkipArticle: () => false,
      onProgress: async () => {},
      onArticle: async article => { saved.push(article) },
      onArticleFailure: async failure => { throw new Error(failure.error) },
      onResource: async () => {},
    })
    const expectedTitle = pagination === 'python' ? 'Python detail title' : 'Detail title'
    expect(saved.map(article => [article.title, article.sourceUrl, article.images?.[0]?.url])).toEqual([
      [expectedTitle, baseUrl + '/detail/one', baseUrl + '/picture.png'],
      [expectedTitle, baseUrl + '/detail/two', baseUrl + '/picture.png'],
    ])
    expect(saved[0]?.fields.content).toContain('<p>Original</p>')
    expect(saved[0]?.fields.content).toContain(`src="${baseUrl}/picture.png"`)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('filters a rule-defined APK whose streamed bytes exceed the task limit', async () => {
  const baseUrl = 'https://93.184.216.34'
  const siteId = SiteId('size-site'), taskId = TaskId('size-task'), ruleId = RuleId('size-rule')
  const timestamp = '2026-12-06'
  const filtered = vi.fn(async () => {})
  const success = vi.fn(async () => {})
  const failure = vi.fn(async () => {})
  const resource = vi.fn(async () => {})
  const root = await mkdtemp(join(tmpdir(),'crawler-size-'))
  try {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
      const path = requestPath(input)
      if (path === '/list/1') return new Response('<li><a href="/app">List title</a></li>')
      if (path === '/app') return new Response('<i>1</i><b>B</b><a class="download" href="/app.apk"></a><main>Body</main>')
      return new Response(new Uint8Array(2048))
    }))
    const engine = new CrawleeEngine({ assetRoot: root, maxRequestsPerMinute: 600, maxRequestRetries: 0, navigationTimeoutSeconds: 3, maxHtmlBytes: 8192, maxDownloadBytes: 8192 })
    await engine.run({
      site: { id: siteId, revision: 0, name: 'Size', baseUrl, allowedHosts: [], notes: '', enabled: true, createdAt: timestamp, updatedAt: timestamp },
      task: { id: taskId, siteId, listRuleId: ruleId, detailRuleId: ruleId, revision: 0, name: 'size', startPage: 1, endPage: 1, storageRoot: root, maxSizeMb: 1/1024, status: 'running', collected: 0, total: 0, skipped: 0, createdAt: timestamp, updatedAt: timestamp },
      run: { id: TaskRunId('size-run'), taskId, attempt: 1, status: 'running', startedAt: timestamp, finishedAt: null, failure: null },
      rule: parseCrawlRule({ version: 1, mode: 'http', list: { urlTemplate: baseUrl+'/list/{page}', itemSelector: 'li', link: {selector:'a', attribute:'href',required:true} },
        detail: { sampleUrl: baseUrl+'/app', fields: { filesize: {selector:'i',required:true}, byteType: {selector:'b'}, content: {selector:'main'} },
          resources: [{kind:'apk',selector:'.download',attribute:'href'}] } }),
      signal: AbortSignal.timeout(4000), shouldSkipArticle: () => false, onProgress: async () => {},
      onArticle: success, onArticleFailure: failure, onArticleFiltered: filtered, onResource: resource,
    })
    expect(filtered).toHaveBeenCalledOnce()
    expect(filtered).toHaveBeenCalledWith(baseUrl+'/app',expect.objectContaining({ fields: { filesize: '1', byteType:'B', downloadUrl:baseUrl+'/app.apk' }, images: [] }),expect.stringContaining('实际大小'))
    expect(success).not.toHaveBeenCalled()
    expect(failure).not.toHaveBeenCalled()
    expect(resource).not.toHaveBeenCalled()
    expect((await readdir(root,{recursive:true})).filter(path => /\.apk$|\.partial-/.test(path))).toEqual([])
  } finally { vi.unstubAllGlobals(); await rm(root,{recursive:true,force:true}) }
})
