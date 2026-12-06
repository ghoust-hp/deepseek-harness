import { describe, expect, it } from 'vitest'
import {
  ArticleId,
  RuleId,
  SiteId,
  TaskId,
  TaskRunId,
  siteCrawlerResourceImageUrl,
  type ArticleRecord,
  type CrawlerEngine,
  type CrawlerImageJob,
  type CrawlerSystemSettings,
  type ResourceRecord,
  type SiteRecord,
  type TaskRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SiteCrawlerRepository } from '../src/repository.ts'
import { SiteCrawlerService } from '../src/service.ts'

const now = '2026-11-21T00:00:00.000Z'
const thumbnail = 'https://cdn.example.com/thumb.jpg'
const gallery = 'https://cdn.example.com/gallery.jpg'
const content = 'https://cdn.example.com/content.jpg'
const watermark = 'data:image/png;base64,AA=='
const settings: CrawlerSystemSettings = {
  requestIntervalSeconds: 1,
  requestTimeoutSeconds: 5, softwareDownloadTimeoutSeconds: 300,
  detailConcurrency: 1,
  imageConcurrency: 1,
}

describe('collection image watermark policy', () => {
  it.each([
    { name: 'watermarks a gallery image when the task enables it', imageUrl: gallery, taskWatermark: true, siteWatermark: true, expected: true },
    { name: 'watermarks a content image when the task enables it', imageUrl: content, taskWatermark: true, siteWatermark: true, expected: true },
    { name: 'skips the thumbnail', imageUrl: thumbnail, taskWatermark: true, siteWatermark: true, expected: false },
    { name: 'skips every image when the task disables it', imageUrl: content, taskWatermark: false, siteWatermark: true, expected: false },
    { name: 'skips every image when the site has no watermark', imageUrl: gallery, taskWatermark: true, siteWatermark: false, expected: false },
  ])('$name', async ({ imageUrl, taskWatermark, siteWatermark, expected }) => {
    const job: CrawlerImageJob = { url: imageUrl, storageRoot: '/tmp/crawler', relativePath: 'site/pics/2026/1121/image.jpg', status: 'pending' }
    const article: ArticleRecord = {
      id: ArticleId('article'), taskId: TaskId('task'), runId: TaskRunId('run'), siteId: SiteId('site'),
      sourceUrl: 'https://example.com/detail', title: 'Fixture',
      fields: { thumb: thumbnail, photos: gallery, content: `<img src="${imageUrl}">` }, images: [job], rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: now,
    }
    const site: SiteRecord = {
      id: SiteId('site'), revision: 0, name: 'Fixture', baseUrl: 'https://example.com', allowedHosts: [], notes: '', enabled: true,
      watermarkPosition: 'br', createdAt: now, updatedAt: now, ...(siteWatermark ? { watermarkDataUrl: watermark } : {}),
    }
    const task: TaskRecord = {
      id: TaskId('task'), siteId: site.id, listRuleId: RuleId('list'), detailRuleId: RuleId('detail'), revision: 0,
      name: 'Fixture', startPage: 1, endPage: 1, storageRoot: '/tmp/crawler', watermark: taskWatermark,
      status: 'running', collected: 0, total: 0, skipped: 0, createdAt: now, updatedAt: now,
    }
    const updated = Promise.withResolvers<ArticleRecord>()
    let seenWatermark: string | undefined
    let savedResource: ResourceRecord | undefined
    const repository = {
      getSystemSettings: () => settings,
      pendingImages: function* () { yield [article, job] as const },
      site: () => site,
      task: () => task,
      saveResource: async (resource: ResourceRecord) => { savedResource = resource },
      resourcesForArticles: () => savedResource ? [savedResource] : [],
      updateArticleImages: async (_id: ArticleId, update: (current: ArticleRecord) => ArticleRecord) => {
        updated.resolve(update(article))
      },
    } as unknown as SiteCrawlerRepository
    const engine = {
      setDetailConcurrency: () => {},
      downloadImage: async (queued: CrawlerImageJob, imageSite: SiteRecord, detailUrl: string) => {
        seenWatermark = imageSite.watermarkDataUrl
        return {
          kind: 'image' as const, watermarked: Boolean(imageSite.watermarkDataUrl), sourceUrl: queued.url, detailUrl,
          storageRoot: queued.storageRoot, relativePath: queued.relativePath, sizeBytes: 1, sha256: 'a'.repeat(64),
        }
      },
    } as unknown as CrawlerEngine
    const service = new SiteCrawlerService(repository, engine, {} as never, {} as never, async () => '')
    try {
      service.resumeImages()
      const saved = await updated.promise
      expect(seenWatermark).toBe(expected ? watermark : undefined)
      expect(saved.images?.[0]?.status).toBe('done')
      expect(saved.fields.content).toBe(`<img src="${siteCrawlerResourceImageUrl(savedResource!.id)}">`)
    } finally {
      await service.close()
    }
  })
})
