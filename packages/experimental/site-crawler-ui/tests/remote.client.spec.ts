import { describe, expect, it } from 'vitest'
import { siteCrawlerRemote } from '../src/client/remote.ts'

describe('siteCrawlerRemote contribution', () => {
  it('mounts every Host endpoint with exact named parameters', () => {
    expect(siteCrawlerRemote.descriptors.map(descriptor => descriptor.id)).toHaveLength(58)
    expect(siteCrawlerRemote.methods['siteCrawler/buildAiRule']?.input().create().parse({ request: { action: 'repair' } }))
      .toEqual({ request: { action: 'repair' } })
    expect(siteCrawlerRemote.methods['siteCrawler/startTask']?.input().create().parse({ id: 'task', expectedRevision: 2 })).toEqual({
      id: 'task', expectedRevision: 2,
    })
    expect(siteCrawlerRemote.methods['siteCrawler/listSyncLogsPage']?.input().create().parse({ taskId: 'sync', page: 1, pageSize: 10 })).toEqual({
      taskId: 'sync', page: 1, pageSize: 10,
    })
    expect(siteCrawlerRemote.methods['siteCrawler/clearTaskArticles']?.input().create().parse({ taskId: 'task', deleteFiles: true })).toEqual({
      taskId: 'task', deleteFiles: true,
    })
    expect(siteCrawlerRemote.methods['siteCrawler/listTaskArticlesPage']?.input().create().parse({
      taskId: 'task', page: 1, pageSize: 10, query: { keyword: 'game', contentStatus: 'failed', imageStatus: 'failed' },
    })).toEqual({
      taskId: 'task', page: 1, pageSize: 10, query: { keyword: 'game', contentStatus: 'failed', imageStatus: 'failed' },
    })
  })
})
