import { describe, expect, it } from 'vitest'
import { formatPythonOutput } from '../src/client/reference/python-output.ts'

describe('Python output display', () => {
  it('indents detail JSON without changing numeric literals', () => {
    expect(formatPythonOutput('{"id":9007199254740993,"title":"测试","images":[]}\n', false)).toEqual([
      '{\n  "id": 9007199254740993,\n  "title": "测试",\n  "images": []\n}',
    ])
  })

  it('indents each page separately and keeps unparseable output visible', () => {
    expect(formatPythonOutput('[第 1 页]\n[{"title":"标题"}]\n\n[第 2 页]\ninvalid JSON\n', true)).toEqual([
      '[第 1 页]', '[\n  {\n    "title": "标题"\n  }\n]', '[第 2 页]', 'invalid JSON',
    ])
  })

  it('previews only a populated top-level detail body and preserves the other JSON literals', () => {
    const output = '{"nested":{"content":"inner"},"\\u0063ontent":"<p>\\u6b63\\u6587</p>","id":9007199254740993}'
    expect(formatPythonOutput(output, false, true)).toEqual([{
      parts: ['{\n  "nested": {\n    "content": "inner"\n  },\n  "\\u0063ontent": ', { html: '<p>正文</p>' }, ',\n  "id": 9007199254740993\n}'],
    }])
    expect(formatPythonOutput('{"content":" "}', false, true)).toEqual(['{\n  "content": " "\n}'])
    expect(formatPythonOutput('{"content":"<p>正文</p>"', false, true)).toEqual(['{"content":"<p>正文</p>"'])
    expect(formatPythonOutput('[{"content":"<p>正文</p>"}]', false, true)).toEqual(['[\n  {\n    "content": "<p>正文</p>"\n  }\n]'])
  })
})
