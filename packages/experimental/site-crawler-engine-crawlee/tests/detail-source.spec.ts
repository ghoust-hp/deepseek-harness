import { expect, it } from 'vitest'
import { parseCrawlRule } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { extractConfiguredDetail } from '../src/detail-source.ts'

it('honors custom site selectors including the separate size unit', () => {
  const url = 'https://example.com/software'
  const rule = parseCrawlRule({
    version: 1, mode: 'http', list: { urlTemplate: url+"/{page}", itemSelector: 'li', link: { selector: 'a', required: true } },
    detail: { sampleUrl: url, fields: {
      title: { selector: '.seo', required: true }, filesize: { selector: 'data', attribute: 'value' },
      byteType: { selector: 'data' }, content: { selector: 'main' },
    } },
  })
  expect(extractConfiguredDetail(rule, { url, body: '<h2 class="seo">SEO</h2><data value="12">KB</data><main>Body</main>' }))
    .toEqual({ title: 'SEO', filesize: '12', byteType: 'KB', content: 'Body' })
})
