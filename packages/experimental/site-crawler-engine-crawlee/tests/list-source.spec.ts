import { describe, expect, it } from 'vitest'
import { detectListSourceJson } from '../src/index.ts'

describe('detectListSourceJson', () => {
  it('detects the 32r data array and normalizes detail URLs', () => {
    expect(detectListSourceJson({
      code: 200,
      data: [
        { fullname: '凑凑名将 v1.2.3安卓版', url: '/app/147208.html' },
        { fullname: '999秒幸存者 v0.0810安卓版', url: '/app/145158.html' },
      ],
    }, 'https://www.32r.com/')).toEqual({
      items: [
        { title: '凑凑名将 v1.2.3安卓版', url: 'https://www.32r.com/app/147208.html' },
        { title: '999秒幸存者 v0.0810安卓版', url: 'https://www.32r.com/app/145158.html' },
      ],
      detected: { arrayPath: 'data', titleField: 'fullname', urlField: 'url' },
    })
  })
})
