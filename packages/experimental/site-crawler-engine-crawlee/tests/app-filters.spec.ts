import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, onTestFinished, expect, it, vi } from 'vitest'
import { RuleId, SiteId, TaskId, TaskRunId, parseCrawlRule, type EngineResource, type EngineArticle, type EngineArticleFailure } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { withinAppSize, yybDownloadInfo } from '../src/app-filters.ts'
import { CrawleeEngine } from '../src/index.ts'

vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))
afterEach(() => vi.unstubAllGlobals())

const page = (data: object) => '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(data) + '</script>'
// ZIP containing a single AndroidManifest.xml entry.
const apk = Buffer.from('UEsDBBQAAAAAAJmwgV3tN8mLCwAAAAsAAAATAAAAQW5kcm9pZE1hbmlmZXN0LnhtbDxtYW5pZmVzdC8+UEsBAhQDFAAAAAAAmbCBXe03yYsLAAAACwAAABMAAAAAAAAAAAAAAIABAAAAAEFuZHJvaWRNYW5pZmVzdC54bWxQSwUGAAAAAAEAAQBBAAAAPAAAAAAA', 'base64')
const download = 'https://imtt2.dd.qq.com/app.apk?channel=1'
const card = (pkg: string) => ({ report_info: { pkgname: pkg }, pkg_name: pkg, download_url: download })
const storePage = (primary: object, recommendation?: object) => page({ props: { pageProps: { dynamicCardResponse: {
  ret: 0, data: { components: [{}, { data: { itemData: [primary] } }, { data: { itemData: [recommendation] } }] },
} } } })

it.each([
  ['300', 'MB', true], ['300.001 MB', '', false], ['0.25', 'GB', true], ['0.5GiB', '', false],
  ['307200', 'KiB', true], ['314572801', 'B', false], ['300m', 'MB', true], ['300m', 'GB', false],
  ['300', '', false], ['未知', 'MB', false], ['0', 'KB', false], ['100BB', '', false],
] as const)('filters %s %s against a 300 MB limit', (size, unit, expected) => {
  expect(withinAppSize(size, unit, 300)).toBe(expected)
})

it('requires an exact package and download URL from the main store card', () => {
  expect(yybDownloadInfo(storePage(card('com.app.one')), 'com.app.one')?.url).toBe('https://imtt.dd.qq.com/app.apk?channel=1')
  expect(yybDownloadInfo(storePage(card('com.other.app'), card('com.app.one')), 'com.app.one')).toBeNull()
  expect(yybDownloadInfo(storePage({ ...card('com.app.one'), download_url: '' }), 'com.app.one')).toBeNull()
  expect(yybDownloadInfo(page({ page: '/404', props: { pageProps: { itemData: [card('com.app.one')] } } }), 'com.app.one')).toBeNull()
  expect(() => yybDownloadInfo('<html>unavailable</html>', 'com.app.one')).toThrow(/应用宝/)
})

it.each([
  { limit: 128, match: true, expected: ['one'], skipped: ['large', 'unknown', 'unlisted', 'nopkg'], requests: 4, failures: 2 },
  { limit: null, match: true, expected: ['large', 'one', 'unknown'], skipped: ['unlisted', 'nopkg'], requests: 6, failures: 2 },
  { limit: 128, match: false, expected: ['badapk', 'error', 'nopkg', 'one', 'unlisted'], skipped: ['large', 'unknown'], requests: 0, failures: 0 },
  { limit: null, match: false, expected: ['badapk', 'error', 'large', 'nopkg', 'one', 'unknown', 'unlisted'], skipped: [], requests: 0, failures: 0 },
])('applies size $limit and store matching $match before collecting resources', async ({ limit, match, expected, skipped, requests, failures }) => {
  const base = 'https://downloads.example'
  const names = ['one', 'large', 'unknown', 'unlisted', 'nopkg', 'error', 'badapk']
  const root = await mkdtemp(join(tmpdir(), 'crawler-app-test-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const files: EngineResource[] = []
  const appRequests: string[] = []
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    const name = url.pathname.split('/').at(-1)!
    if (url.host === 'sj.qq.com') {
      appRequests.push(name)
      expect(new Headers(init?.headers).get('user-agent')).toContain('Mobile')
      if (name === 'com.test.error') return new Response('', { status: 503 })
      if (name === 'com.test.unlisted') return new Response('', { status: 404 })
      const matched = card(name)
      return new Response(storePage({ ...matched, version_name: '1.23c', download_url: download.replace('https:', 'http:') + (name === 'com.test.badapk' ? '&bad=1' : '') }))
    }
    if (url.hostname === 'imtt.dd.qq.com') {
      expect(url.protocol).toBe('https:')
      return Response.redirect('https://imtt.edge.tcdnos.com' + url.pathname + url.search)
    }
    if (url.hostname === 'imtt.edge.tcdnos.com') return new Response(url.searchParams.has('bad') ? 'Not an APK' : apk)
    if (url.pathname === '/list/1') return new Response(names.map(n => `<li><a href="/${n}">${n}</a></li>`).join(''))
    return new Response('<main>body</main>')
  }))
  const engine = new CrawleeEngine({ assetRoot: '/tmp', maxRequestsPerMinute: 60, maxRequestRetries: 0, navigationTimeoutSeconds: 5, maxHtmlBytes: 8192, maxDownloadBytes: 8192 })
  const siteId = SiteId('site'), ruleId = RuleId('rule'), taskId = TaskId('task'), now = '2026-12-01T00:00:00Z'
  const saved: EngineArticle[] = [], failed: EngineArticleFailure[] = [], filtered: string[] = []
  const progress = vi.fn(async (_found: number, _processed: number, _skipped: number) => {})
  await engine.run({
    site: { id: siteId, name: 'Fixture', revision: 0, baseUrl: base, allowedHosts: [], notes: '', enabled: true, createdAt: now, updatedAt: now },
    task: { id: taskId, listRuleId: ruleId, detailRuleId: ruleId, siteId, revision: 0, name: 'Fixture', startPage: 1, endPage: 1, storageRoot: root, status: 'running', total: 0, collected: 0, skipped: 0, maxSizeMb: limit, matchYyb: match, createdAt: now, updatedAt: now },
    run: { id: TaskRunId('run'), taskId, attempt: 1, status: 'running', startedAt: now, finishedAt: null, failure: null },
    rule: parseCrawlRule({ version: 1, mode: 'http', list: { urlTemplate: base + '/list/{page}', itemSelector: 'li', link: { selector: 'a', attribute: 'href', required: true } }, detail: { sampleUrl: base + '/one', fields: { title: { selector: 'h1', required: true } } } }),
    requestIntervalSeconds: -1, signal: AbortSignal.timeout(5000), shouldSkipArticle: () => false,
    extractDetailWithPython: async sample => {
      const name = new URL(sample.url).pathname.slice(1)
      return { title: name, version: name === 'one' ? '' : 'v1.23c', filesize: name === 'large' ? '129' : name === 'unknown' ? '' : '128', byteType: 'MB', apkpgname: name === 'nopkg' ? '' : 'com.test.' + name, content: '<img src="/image.png">' }
    },
    onArticle: async article => { saved.push(article) }, onArticleFailure: async item => { failed.push(item) },
    onArticleFiltered: async (url, article, reason) => { expect(article.fields).not.toHaveProperty('content'); expect(article.fields).toHaveProperty('filesize'); expect(reason).toBeTruthy(); filtered.push(new URL(url).pathname.slice(1)) }, onProgress: progress,
    onResource: async resource => { files.push(resource) },
  })
  expect(saved.map(a => a.title).sort()).toEqual(expected)
  expect(filtered.sort()).toEqual([...skipped].sort())
  expect(failed).toHaveLength(failures)
  if (failures) expect(failed.map(row => row.error)).toEqual(expect.arrayContaining([expect.stringContaining('503'), expect.stringContaining('APK 下载失败')]))
  for (const row of failed) {
    expect(row.fields?.apkpgname).toBeTruthy()
    if (row.error.includes('APK 下载失败')) { expect(row.downloadStatus).toBe('failed'); expect(row.fields?.downloadUrl).toBeTruthy() }
  }
  expect(files).toHaveLength(match ? saved.length : 0)
  if (match) {
    expect(await readdir(join(root, 'Fixture/apk'))).toHaveLength(files.length)
    for (const resource of files) {
      expect(resource).toMatchObject({ kind: 'apk', storageRoot: root, sourceUrl: 'http://imtt.dd.qq.com/app.apk?channel=1', sizeBytes: apk.length, sha256: createHash('sha256').update(apk).digest('hex') })
      expect(resource.relativePath).toBe(`Fixture/apk/com.test.${new URL(resource.detailUrl).pathname.slice(1)}_v1.23c.apk`)
      expect(saved.some(article => article.sourceUrl === resource.detailUrl)).toBe(true)
      await expect(readFile(join(root, resource.relativePath))).resolves.toEqual(apk)
    }
  }
  expect(appRequests).toHaveLength(requests)
  expect(progress.mock.calls.reduce((sum, [, , count]) => sum + count, 0)).toBe(skipped.length)
  for (const article of saved) {
    expect(article.images).toHaveLength(1)
    expect(article.fields.downloadUrl).toBe(match ? 'http://imtt.dd.qq.com/app.apk?channel=1' : undefined)
  }
})
