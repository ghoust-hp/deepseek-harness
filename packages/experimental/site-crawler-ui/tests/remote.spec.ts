import { describe, expect, it } from 'vitest'
import { siteCrawlerRemote } from '@deepseek-ai/dsh-experimental-site-crawler-ui/client'

describe('siteCrawlerRemote contribution', () => {
  it('mounts every Host endpoint with exact named parameters', () => {
    expect(siteCrawlerRemote.descriptors.map(descriptor => descriptor.id)).toHaveLength(28)
    expect(siteCrawlerRemote.methods['siteCrawler/startTask']?.input().create().parse({ id: 'task', expectedRevision: 2 })).toEqual({
      id: 'task', expectedRevision: 2,
    })
  })
})
