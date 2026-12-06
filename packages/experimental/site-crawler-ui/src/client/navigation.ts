import { useSyncExternalStore } from 'react'

/** Pages exposed below the site-crawler sidebar entry. */
export type CrawlerPageId = 'query' | 'overview' | 'sites' | 'rules' | 'tasks' | 'storage' | 'rewrite' | 'sources' | 'sync' | 'settings'

let currentPage: CrawlerPageId = 'overview'
const listeners = new Set<() => void>()

/** Select a crawler page and notify both sidebar and content consumers. */
export function selectCrawlerPage(page: CrawlerPageId): void {
  currentPage = page
  for (const listener of listeners) listener()
}

/** Observe crawler page selection outside React. */
export function subscribeCrawlerPage(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Read the selected crawler page from a React component. */
export function useCrawlerPage(): CrawlerPageId {
  return useSyncExternalStore(subscribeCrawlerPage, () => currentPage, () => currentPage)
}
