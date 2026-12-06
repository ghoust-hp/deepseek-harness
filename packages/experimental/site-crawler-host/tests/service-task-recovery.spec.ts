import { access, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ArticleId,
  ResourceId,
  RuleId,
  RuleRevisionId,
  SiteId,
  TaskId,
  TaskRunId,
  parseCrawlRule,
  type ArticleRecord,
  type CrawlerEngine,
  type CrawlerImageJob,
  type CrawlerSystemSettings,
  type ResourceRecord,
  type SiteRecord,
  type TaskRecord,
  type TaskRunRecord,
} from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { SiteCrawlerRepository } from '../src/repository.ts'
import { SiteCrawlerService, taskOutcomeFromStats } from '../src/service.ts'

const now = '2026-11-21T00:00:00.000Z'
const settings: CrawlerSystemSettings = {
  requestIntervalSeconds: 1,
  requestTimeoutSeconds: 5, softwareDownloadTimeoutSeconds: 300,
  detailConcurrency: 1,
  imageConcurrency: 1,
}
const site: SiteRecord = {
  id: SiteId('site'), revision: 0, name: 'Fixture', baseUrl: 'https://example.com', allowedHosts: [],
  notes: '', enabled: true, createdAt: now, updatedAt: now,
}
const failedTask: TaskRecord = {
  id: TaskId('task'), siteId: site.id, listRuleId: RuleId('list'), detailRuleId: RuleId('detail'), revision: 2,
  name: 'Fixture', startPage: 1, endPage: 1, storageRoot: '/tmp/crawler', watermark: true,
  status: 'failed', collected: 20, total: 24, skipped: 0, createdAt: now, updatedAt: now,
}
const engine = {
  setDetailConcurrency: () => {},
  run: async () => {},
} as unknown as CrawlerEngine

describe('task result classification', () => {
  it('distinguishes success, partial success, and failure', () => {
    const empty = { collected: 0, failedContent: 0, imagesDone: 0, imagesFailed: 0, imagesPending: 0 }
    expect(taskOutcomeFromStats(empty, 3).status).toBe('completed')
    expect(taskOutcomeFromStats(empty).status).toBe('failed')
    expect(taskOutcomeFromStats({ collected: 90, failedContent: 0, imagesDone: 100, imagesFailed: 0, imagesPending: 0 }).status).toBe('completed')
    expect(taskOutcomeFromStats({ collected: 89, failedContent: 1, imagesDone: 99, imagesFailed: 1, imagesPending: 0 })).toMatchObject({ status: 'partial' })
    expect(taskOutcomeFromStats({ collected: 0, failedContent: 1, imagesDone: 0, imagesFailed: 0, imagesPending: 0 })).toMatchObject({ status: 'failed' })
  })
})

describe('task failure retry', () => {
  it('resets failed images and resumes the task status before continuing content', async () => {
    const failedImage: CrawlerImageJob = {
      url: 'https://cdn.example.com/gallery.jpg', storageRoot: '/tmp/crawler',
      relativePath: 'site/pics/2026/1121/image.jpg', status: 'failed', error: 'network',
    }
    let article: ArticleRecord = {
      id: ArticleId('article'), taskId: failedTask.id, runId: TaskRunId('old-run'), siteId: site.id,
      sourceUrl: 'https://example.com/detail', title: 'Fixture', fields: { thumb: '', photos: failedImage.url },
      images: [failedImage], rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: now,
    }
    let task = failedTask
    const transitions: string[] = []
    const rule = parseCrawlRule({
      version: 1, mode: 'http',
      list: { urlTemplate: 'https://example.com/list/{page}', itemSelector: 'li', link: { selector: 'a', required: true } },
      detail: { sampleUrl: 'https://example.com/detail', fields: { title: { selector: 'h1', required: true } } },
    })
    const header = (id: string, revisionId: string) => ({
      id: RuleId(id), siteId: site.id, revision: 0, name: id, activeRevisionId: RuleRevisionId(revisionId), createdAt: now, updatedAt: now,
    })
    const repository = {
      getSystemSettings: () => settings,
      task: () => task,
      site: () => site,
      listRules: () => [header('list', 'list-revision'), header('detail', 'detail-revision')],
      ruleRevision: () => ({ id: RuleRevisionId('revision'), ruleId: RuleId('list'), number: 1, rule, testedAt: null, createdAt: now }),
      listArticles: () => [article],
      updateArticleImages: async (_id: ArticleId, update: (current: ArticleRecord) => ArticleRecord) => { article = update(article) },
      resetTaskProgress: async () => {
        task = { ...task, revision: task.revision + 1, collected: 0, total: 0, skipped: 0 }
        return task
      },
      transitionTask: async (_id: TaskId, expectedRevision: number, next: TaskRecord['status']) => {
        expect(task.revision).toBe(expectedRevision)
        task = { ...task, status: next, revision: task.revision + 1 }
        transitions.push(next)
        return task
      },
      nextTaskRunAttempt: () => 1,
      saveTaskRun: async (_run: TaskRunRecord) => {},
      pendingImages: function* () {},
      taskImageStatus: () => ({ pending: 0, failed: 0 }),
      taskArticleStats: () => ({ collected: 1, failedContent: 0, imagesDone: 0, imagesFailed: 0, imagesPending: 0 }),
      updateTaskRun: async () => {},
      updateTaskProgress: async () => task,
      hasArticle: () => true,
    } as unknown as SiteCrawlerRepository
    const service = new SiteCrawlerService(repository, engine, {} as never, {} as never, async () => '')
    try {
      const starting = service.startTask(failedTask.id, failedTask.revision)
      await expect(service.startTask(failedTask.id, failedTask.revision)).rejects.toMatchObject({ code: 'invalid-transition' })
      const running = await starting
      expect(running).toMatchObject({ status: 'running', collected: 0, total: 0, skipped: 0 })
      expect(article.images?.[0]).toMatchObject({ status: 'pending', error: undefined })
      expect(transitions.slice(0, 2)).toEqual(['queued', 'running'])
    } finally {
      await service.close()
    }
  })
})

describe('task data clearing', () => {
  it.each([
    { deleteFiles: false, expectedFile: true, articlesCleared: false },
    { deleteFiles: true, expectedFile: false, articlesCleared: false },
    { deleteFiles: true, expectedFile: false, articlesCleared: true },
  ])('$deleteFiles file option clears task-run resources when articlesCleared=$articlesCleared', async ({ deleteFiles, expectedFile, articlesCleared }) => {
    const root = await mkdtemp(join(tmpdir(), 'site-crawler-clear-'))
    const relativePath = 'site/pics/2026/1121/image.jpg'
    const path = join(root, relativePath)
    await mkdir(join(root, 'site/pics/2026/1121'), { recursive: true })
    await writeFile(path, 'image')
    const article: ArticleRecord = {
      id: ArticleId('article'), taskId: failedTask.id, runId: TaskRunId('run'), siteId: site.id,
      sourceUrl: 'https://example.com/detail', title: 'Fixture', fields: {}, images: [],
      rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '', createdAt: now,
    }
    const resource: ResourceRecord = {
      id: ResourceId('resource'), runId: TaskRunId('run'), siteId: site.id, kind: 'image',
      sourceUrl: 'https://cdn.example.com/image.jpg', detailUrl: article.sourceUrl, relativePath, storageRoot: root,
      sizeBytes: 5, sha256: 'a'.repeat(64), createdAt: now,
    }
    const resources = new Map([[resource.id, resource]])
    const repository = {
      getSystemSettings: () => settings,
      listTaskArticlesPage: () => ({ items: articlesCleared ? [] : [article], page: 1, pageSize: 10, total: articlesCleared ? 0 : 1 }),
      articles: () => articlesCleared ? [] : [article],
      resourcesForArticles: () => [...resources.values()],
      resourcesForTask: () => [...resources.values()],
      deleteArticles: () => articlesCleared ? 0 : 1,
      resource: (id: ResourceId) => resources.get(id),
      listResources: () => [...resources.values()],
      deleteResources: async (ids: readonly ResourceId[]) => {
        let deleted = 0
        for (const id of ids) if (resources.delete(id)) deleted += 1
        return deleted
      },
      clearTaskProgress: async () => {},
    } as unknown as SiteCrawlerRepository
    const service = new SiteCrawlerService(repository, engine, {} as never, {} as never, async () => '')
    try {
      const result = await service.clearTaskArticles(failedTask.id, deleteFiles)
      expect(result).toEqual({ deletedArticles: articlesCleared ? 0 : 1, deletedResources: 1, failedImages: 0 })
      if (expectedFile) await expect(access(path)).resolves.toBeUndefined()
      else await expect(access(path)).rejects.toThrow()
    } finally {
      await service.close()
    }
  })
})
