// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import type {} from '../src/client/index.ts'
import { en } from '../src/client/locales.ts'
import { ContentPreview } from '../src/client/reference/ContentPreview.tsx'

it.each([true, false])('shows formatted content while stripping active markup (saved images enabled: %s)', async (allowLocalImages) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  const messages: Readonly<Record<string, string>> = en
  const local = '/api/site-crawler/resource-image?id=a0d0ed7e-47ea-4080-82bc-f070d0d291d2'
  const html = [
      '<h2>Heading</h2><p><strong>Body</strong></p><ul><li>Item</li></ul>',
      '<img src="https://cdn.example.com/image.png" alt="Cover" onerror="throw 0">',
      '<img data-src="../images/detail.webp" alt="Detail" srcset="https://example.com/other.png 2x">',
      '<img src="http://127.0.0.1/image.png" alt="Local image">',
      '<img src="javascript:throw 0"><script>throw 0</script><a href="https://example.com/" onclick="throw 0">Link</a>',
      `<img src="${local}" alt="Saved"><img src="${local}&amp;extra=1" alt="Invalid">`,
  ].join('\n')
  await act(async () => root.render(createElement(ContentPreview, {
    html,
    pageUrl: 'https://example.com/apps/item/',
    allowLocalImages,
    t: key => messages[key] ?? key,
  })))
  const trigger = container.querySelector('button')!
  expect(trigger.textContent).toBe(en.aiRuleViewContent)
  expect(document.querySelector('[role="dialog"]')).toBeNull()

  trigger.focus()
  await act(async () => trigger.click())
  const dialog = document.querySelector('[role="dialog"]')!
  expect(dialog.getAttribute('aria-label')).toBe(en.aiRuleContentPreview)
  expect(dialog.querySelector('article h2')?.textContent).toBe('Heading')
  expect([...dialog.querySelectorAll('article img')].map(image => image.getAttribute('src'))).toEqual([
    'https://cdn.example.com/image.png', 'https://example.com/apps/images/detail.webp', ...(allowLocalImages ? [local] : []),
  ])
  expect(dialog.querySelector('article script, article [onerror], article [onclick], article a[href], article [srcset]')).toBeNull()
  const [rich, source] = dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  expect(rich?.textContent).toBe(en.articleRichText)
  expect(source?.textContent).toBe(en.articleHtmlSource)
  await act(async () => source!.click())
  expect(source?.getAttribute('aria-selected')).toBe('true')
  expect(dialog.querySelector('pre code')?.textContent).toBe(html)
  expect(dialog.querySelector('article, script, img')).toBeNull()
  await act(async () => source!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
  expect(rich?.getAttribute('aria-selected')).toBe('true')
  expect(dialog.querySelector('article h2')?.textContent).toBe('Heading')

  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
