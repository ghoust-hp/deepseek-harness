// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { TaskArticleQuery } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type {} from '../src/client/index.ts'
import { zh } from '../src/client/locales.ts'
import Rewrite from '../src/client/reference/pages/Rewrite.tsx'
import Rules from '../src/client/reference/pages/Rules.tsx'
import Tasks from '../src/client/reference/pages/Tasks.tsx'
import type { Article } from '../src/client/reference/store.tsx'
import { outcomesByTask } from '../src/client/reference/task-outcomes.ts'

const { useStore } = vi.hoisted(() => ({ useStore: vi.fn() }))
vi.mock('../src/client/reference/store.tsx', () => ({ useStore, FIXED_DETAIL_FIELD_META: [], WM_LABEL: {} }))
vi.mock('../src/client/reference/LocalResourceImage.tsx', () => ({
  LocalResourceImage: ({ id, alt }: { id?: string; alt: string }) => createElement('img', { alt, 'data-resource-id': id }),
}))

it('shows collection outcomes and app fields in the task details', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // Radix scrolls the selected option into view when the menu receives focus.
  const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
    if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView)
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    vi.unstubAllGlobals()
  })
  const article: Article = {
    id: 'article', taskId: 'task', siteId: 'site', sourceUrl: 'https://example.com/app', title: 'List page excerpt', version: '2.0',
    fields: { downloadUrl: 'https://example.com/package.apk', apptitle: 'Example app', apkpgname: 'com.example.app', title: 'Example SEO', thumb: 'https://example.com/cover.png',
      photos: 'https://example.com/gallery.png', version: '2.0', filesize: '12', byteType: 'MB', content: '<p>Extracted body</p>' },
    status: 'raw', collectionStatus: 'collected', time: '2026-11-28 09:24',
    images: [{ status: 'done', url: 'https://example.com/cover.png', storageRoot: '/tmp/fixture', relativePath: 'cover.png' }],
  }
  const failed: Article = { ...article, id: 'missing', sourceUrl: 'https://example.com/missing', title: 'Missing app', fields: {},
    collectionStatus: 'failed', collectionError: 'Navigation failed with HTTP 404', images: [] }
  const resources = [{ id: 'package', siteId: article.siteId, kind: 'apk', detailUrl: article.sourceUrl, url: article.fields.downloadUrl, path: 'apk/package.apk' }, { id: 'cover', kind: 'image', detailUrl: article.sourceUrl, url: article.fields.thumb }]
  const loadTaskArticlesPage = vi.fn(async (_taskId: string, _page: number, _pageSize: number, query: TaskArticleQuery) => {
    const items = query.keyword ? [failed] : [article, failed]
    return { ok: true, items, resources, total: items.length }
  })
  const openResourceDirectory = vi.fn()
  const retryAttempt = Promise.withResolvers<boolean>()
  const startTask = vi.fn(() => retryAttempt.promise)
  const toastMsg = vi.fn()
  const allRows = [{ id: 'task', revision: 3, status: 'partial', name: 'Example task', siteId: 'site', startPage: 1, endPage: 1, collected: 2, total: 2 }]
  useStore.mockReturnValue({
    applyManagement: (page: { tasks: typeof allRows }) => { useStore().tasks = page.tasks },
    crawler: { listManagementPage: async (_kind: string, _page: number, _size: number, site: string, _keyword: string, status: string) => {
      const ids = site !== 'empty' && status === 'all' ? ['task'] : []
      return { ok: true, value: { tasks: allRows.filter(row => ids.includes(row.id)), total: ids.length, statusCounts: { all: site === 'empty' ? 0 : 1 } } }
    } },
    tasks: allRows,
    articles: [article, failed],
    openResourceDirectory,
    resources, taskStats: { task: { collected: 1, failedContent: 1, imagesDone: 1, imagesPending: 0, imagesFailed: 0 } },
    taskRuns: [], sites: [{ id: 'site', name: 'Example site' }, { id: 'empty', name: 'Empty site' }], rules: [], siteName: () => 'Example site',
    loadTaskArticlesPage, startTask, toastMsg,
  })
  const labels: Readonly<Record<string, string>> = zh
  await act(async () => root.render(createElement(Tasks, {
    t: (key: string, params?: Record<string, unknown>) => (labels[key] ?? key).replace(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? '')),
  })))

  const siteButton = (title: string) => container.querySelector<HTMLButtonElement>(`nav button[title="${title}"]`)!
  await act(async () => siteButton('Empty site').click())
  expect(container.textContent).not.toContain('Example task')
  expect(container.querySelector('form [role="combobox"]')?.textContent).toContain('全部 (0)')
  await act(async () => siteButton('Example site').click())
  expect(siteButton('Example site').getAttribute('aria-pressed')).toBe('true')
  expect(container.textContent).toContain('部分成功')
  expect(container.textContent).toContain('已处理 2 / 2 条')
  expect(container.textContent).toContain('正文成功 1 条 · 失败 1 条')
  expect(container.textContent).toContain('图片 1 / 1 张')
  const retry = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === '重试')!
  await act(async () => retry.click())
  expect(startTask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'task', revision: 3 }))
  expect(retry.disabled).toBe(true)
  await act(async () => retryAttempt.resolve(true))
  expect(toastMsg).toHaveBeenCalledWith('已开始重试')
  expect(retry.disabled).toBe(false)

  const statusFilter = container.querySelector('form')!
  const taskStatus = statusFilter.querySelector<HTMLButtonElement>('[role="combobox"]')!
  const statusLabel = statusFilter.querySelector('label')!
  expect(statusLabel.textContent).toBe('任务状态')
  expect(statusLabel.htmlFor).toBe(taskStatus.id)
  expect(taskStatus.textContent).toContain('全部 (1)')
  const submitStatus = statusFilter.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const resetStatus = submitStatus.nextElementSibling
  expect(resetStatus).toBeInstanceOf(HTMLButtonElement)
  expect(resetStatus?.textContent).toBe('重置')
  expect(resetStatus?.querySelector('svg')).toBeTruthy()
  await act(async () => taskStatus.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  const failedStatus = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent?.trim() === '失败 (0)')!
  await act(async () => failedStatus.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  expect(taskStatus.textContent).toContain('失败 (0)')
  expect(container.textContent).toContain('Example task')
  await act(async () => submitStatus.click())
  expect(container.textContent).not.toContain('Example task')
  await act(async () => { if (resetStatus instanceof HTMLButtonElement) resetStatus.click() })
  expect(container.textContent).toContain('Example task')
  expect(taskStatus.textContent).toContain('全部 (1)')

  const details = [...container.querySelectorAll('button')].find(button => button.textContent?.trim() === '详情')
  expect(details).toBeDefined()
  await act(async () => details!.click())
  const dialog = container.querySelector('[role="dialog"]')!
  const table = dialog.querySelector('table.crawler-data-table')!
  expect([...table.querySelectorAll('th')].map(heading => heading.textContent)).toEqual([
    'APP名称', '缩略图', '包名', 'SEO 标题', '版本', '大小', '组图', '内容', '原始地址', '采集时间', '软件下载地址', 'APK 下载状态', '本地 APK 路径',
  ])
  const rows = table.querySelectorAll('tbody tr')
  expect([...rows[0]!.querySelectorAll('td')].map(cell => cell.textContent)).toEqual([
    'Example app', '', 'com.example.app', 'Example SEO', '2.0', '12 MB', '共 1 张', 'Extracted body', article.sourceUrl, '2026-11-28 09:24', 'https://example.com/package.apk', '已下载', 'apk/package.apk',
  ])
  expect(rows[0]!.querySelectorAll('td')[8]?.querySelector('a')?.href).toBe(article.sourceUrl)
  rows[0]!.querySelector<HTMLButtonElement>('button[aria-label="打开所在文件夹"]')!.click()
  expect(openResourceDirectory).toHaveBeenCalledWith('package')
  expect(rows[1]!.querySelector('button[aria-label="打开所在文件夹"]')).toBeNull()
  expect(rows[0]!.querySelector('button[aria-label="复制包名"]')).toBeTruthy()
  expect(rows[1]!.querySelectorAll('td')[2]?.textContent).toBe('-')
  expect(rows[1]!.querySelector('button[aria-label="复制包名"]')).toBeNull()
  expect(rows[0]!.querySelector('img[alt="缩略图"]')?.getAttribute('data-resource-id')).toBe('cover')
  expect(rows[1]!.querySelectorAll('td')[7]?.textContent).toBe('Navigation failed with HTTP 404')
  const search = dialog.querySelector<HTMLButtonElement>('form button[type="submit"]')!
  expect(search.textContent).toBe('查询')
  expect([...dialog.querySelectorAll('button')].some(button => button.textContent?.trim() === '重试')).toBe(false)
  const keyword = dialog.querySelector<HTMLInputElement>('form input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(keyword, ' 404 ')
    keyword.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(loadTaskArticlesPage).toHaveBeenCalledTimes(1)
  await act(async () => search.click())
  expect(loadTaskArticlesPage).toHaveBeenLastCalledWith('task', 1, 10, { keyword: '404', contentStatus: 'all', imageStatus: 'all' })
  expect(table.querySelectorAll('tbody tr')).toHaveLength(1)
  const resetSearch = [...dialog.querySelectorAll<HTMLButtonElement>('form button')].find(button => button.textContent === '重置')!
  await act(async () => resetSearch.click())
  expect(keyword.value).toBe('')
  expect(loadTaskArticlesPage).toHaveBeenLastCalledWith('task', 1, 10, { keyword: '', contentStatus: 'all', imageStatus: 'all' })
  expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
  await act(async () => table.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click())
  expect(document.querySelector('[role="dialog"] article p')?.textContent).toBe('Extracted body')
})

it('counts an older article through resource ownership without duplicating it for the same task', () => {
  const sourceUrl = 'https://example.com/app'
  const outcomes = outcomesByTask([{ sourceUrl }], [
    { runId: 'earlier-run', detailUrl: sourceUrl }, { runId: 'later-run', detailUrl: sourceUrl },
  ], [{ id: 'earlier-run', taskId: 'task' }, { id: 'later-run', taskId: 'task' }])
  expect(outcomes.get('task')).toEqual({ contentDone: 1, contentFailed: 0, imagesDone: 0, imagesFailed: 0, imagesPending: 0 })
})

it('orders the rewrite columns and opens the same rich-text preview for collected content', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const writeText = vi.fn(async (_value: string) => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
    vi.unstubAllGlobals()
  })
  const article: Article = {
    id: 'article', siteId: 'site', sourceUrl: 'https://example.com/app', title: 'List-page excerpt', version: '2.0',
    fields: { title: 'Detail SEO title', apptitle: 'App display name', apkname: 'Software name', catType: 'Utility',
      apkpgname: 'com.example.long.application.package', md5value: '3de0b3969697cb4e7913e7e6f12c0ab9',
      seokeyword: 'Search keyword', keywords: 'Tag', version: '2.0', filesize: '13.5', byteType: 'MB',
      content: '<p><strong>Extracted body</strong></p>' },
    rewritten: '<p><em>Rewrite</em></p>', status: 'done', time: '2026-11-28 09:24',
  }
  const toastMsg = vi.fn()
  useStore.mockReturnValue({
    resources: [], sites: [{ id: 'site', name: 'Example site' }], prompts: [], toastMsg, siteName: () => 'Example site', loadArticleSyncStatus: async () => ({ok:false}),
    loadArticlesPage: async () => ({ ok: true, items: [article], resources: [], total: 1 }),
  })
  const labels: Readonly<Record<string, string>> = zh
  await act(async () => root.render(createElement(Rewrite, {
    t: (key: string, params?: Record<string, unknown>) => (labels[key] ?? key).replace(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? '')),
  })))

  const table = container.querySelector('table.crawler-data-table')!
  expect([...table.querySelectorAll('th')].map(heading => heading.textContent).slice(1, -1)).toEqual([
    '缩略图', 'APP名称', '类别', 'SEO 标题', 'SEO 关键字', '标签', '版本号', '大小', '采集内容',
    '组图', '软件名', '包名', 'MD5', '厂商', '备案号', '原始地址', '站点名', '采集时间',
  ])
  const cells = [...table.querySelectorAll('tbody td')].slice(1, -1)
  expect(cells.map(cell => cell.textContent)).toEqual([
    '-', 'App display name已仿写', 'Utility', 'Detail SEO title', 'Search keyword', 'Tag', '2.0', '13.5 MB', 'Extracted body',
    '-', 'Software name', 'com.example.long.application.package', '3de0b3969697cb4e7913e7e6f12c0ab9', '-', '-', 'https://example.com/app', 'Example site', '2026-11-28 09:24',
  ])
  for (const field of ['APP名称', '包名', 'MD5']) {
    const copy = table.querySelector<HTMLButtonElement>(`button[aria-label="复制${field}"]`)
    await act(async () => copy!.click())
    expect(toastMsg).toHaveBeenCalledWith(`已复制${field}`, 'success')
  }
  expect(writeText.mock.calls).toEqual([['App display name'], ['com.example.long.application.package'], ['3de0b3969697cb4e7913e7e6f12c0ab9']])
  await act(async () => cells[8]!.querySelector('button')!.click())
  expect(document.querySelector('[role="dialog"] article strong')?.textContent).toBe('Extracted body')
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})))
  const details = [...table.querySelectorAll('button')].find(button => button.textContent?.trim() === '详情')!
  await act(async () => details.click())
  const [original, rewrite] = document.querySelectorAll('.crawler-rewrite-column')
  expect(original?.querySelector('article strong')?.textContent).toBe('Extracted body')
  expect(rewrite?.querySelector('article em')?.textContent).toBe('Rewrite')
  await act(async () => original!.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!.click())
  expect(original?.querySelector('pre code')?.textContent).toBe(article.fields.content)
  expect(rewrite?.querySelector('article em')?.textContent).toBe('Rewrite')
  await act(async () => rewrite!.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!.click())
  expect(rewrite?.querySelector('pre code')?.textContent).toBe(article.rewritten)
})

it('switches the rule list between a site, an empty site and all sites', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })
  const sites = ['A', 'B', 'C'].map(id => ({ id, name: id }))
  const allRows = sites.slice(0, 2).map(site => ({ id: site.id, siteId: site.id, name: site.id + ' rule', type: 'detail', fields: [] }))
  useStore.mockReturnValue({
    applyManagement: (page: { rules: typeof allRows }) => { useStore().rules = page.rules },
    crawler: { listManagementPage: async (_kind: string, _page: number, _size: number, site: string) => {
      const ids = ['A', 'B'].filter(id => !site || site === id)
      return { ok: true, value: { rules: allRows.filter(row => ids.includes(row.id)), total: ids.length, statusCounts: { all: site === 'empty' ? 0 : 1 } } }
    } },
    sites, tasks: [], siteName: (id: string) => id,
    rules: allRows,
  })
  await act(async () => root.render(createElement(Rules, { t: key => zh[key], tab: 0, setTab: vi.fn() })))
  const select = (name: string) => act(async () => container.querySelector<HTMLButtonElement>(`nav button[title="${name}"]`)!.click())
  await select('B')
  expect(container.querySelector('tbody')?.textContent).toContain('B rule')
  expect(container.querySelector('tbody')?.textContent).not.toContain('A rule')
  await select('C')
  expect(container.querySelectorAll('tbody tr')).toHaveLength(0)
  await select(zh.queryAllSites)
  expect(container.querySelectorAll('tbody tr')).toHaveLength(2)
})
