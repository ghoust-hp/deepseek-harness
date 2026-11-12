import { describe, expect, it } from 'vitest'
import { parseCrawlRule, SITE_CRAWLER_CONTRACT_VERSION } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { extractDetailHtml, extractListHtml, extractResourceHtml } from '../src/rule-runner.ts'

const rule = parseCrawlRule({ version: SITE_CRAWLER_CONTRACT_VERSION, mode: 'http', list: {
  urlTemplate: 'https://downloads.example/page/{page}', itemSelector: '.app', link: { selector: 'a', attribute: 'href', required: true }, title: { selector: '.title' },
}, detail: { sampleUrl: 'https://downloads.example/app/one', fields: {
  title: { selector: 'h1', required: true }, screenshots: { selector: '.shot', attribute: 'src', multiple: true },
}, resources: [{ kind: 'apk', selector: '.download', attribute: 'href', required: true }] } })

describe('declarative extraction', () => {
  it('extracts list and multi-value detail fields', () => {
    expect(extractListHtml('<div class="app"><a href="/one"><span class="title">One</span></a></div>', rule)).toEqual([{ link: '/one', title: 'One' }])
    expect(extractDetailHtml('<h1>One</h1><img class="shot" src="a.webp"><img class="shot" src="b.webp">', rule)).toEqual({ title: 'One', screenshots: ['a.webp', 'b.webp'] })
  })
  it('fails when a required field is absent', () => { expect(() => extractDetailHtml('<p>missing</p>', rule)).toThrow(/Required field title/) })
  it('extracts declarative resource targets', () => {
    expect(extractResourceHtml('<a class="download" href="/files/app.apk">Download</a>', rule)).toEqual([{
      kind: 'apk', url: '/files/app.apk', pathTemplate: '{siteId}/{runId}/{kind}/{filename}', required: true,
    }])
  })
})
