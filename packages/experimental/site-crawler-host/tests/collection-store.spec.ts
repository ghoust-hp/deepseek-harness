import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { openCollectionTables } from '../src/collection-store.ts'

it('migrates names, rule extensions and ordered image jobs independently on reopening', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE u_site_crawler_articles (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    const image = { url: 'https://example.org/1', status: 'failed', error: 'timeout', relativePath: '1.png', storageRoot: '/tmp' }
    const article = {
      id: 'a', siteId: 's', taskId: null, runId: null, sourceUrl: 'https://example.org/app', title: 'List title',
      fields: { title: 'SEO title', apptitle: 'App', apkname: 'Package label', photos: ['2','1'], custom: ['foo'] },
      images: [image], createdAt: '2026-12-05', rewriteStatus: 'raw', rewrittenContent: '', rewritePrompt: '',
    }
    db.prepare('INSERT INTO u_site_crawler_articles VALUES (?,?)').run(article.id, JSON.stringify(article))
    openCollectionTables(db)
    const store = openCollectionTables(db)
    const found = store.findArticle('s', article.sourceUrl)!
    expect(found).toMatchObject(article)
    expect(db.prepare('SELECT apptitle,apkname,title,recordTitle FROM crawler_articles').get())
      .toMatchObject({ apptitle: 'App', apkname: 'Package label', title: 'SEO title', recordTitle: 'List title' })
    await store.articles.update(found.id, current => ({ ...current, images: [] }))
    expect(store.articles.get(found.id)?.images).toEqual([])
    expect(await store.articles.deleteMany([found.id,found.id])).toBe(1)
    expect(store.hasCollectedArticle('s', article.sourceUrl)).toBe(false)
  } finally {
    db.close()
  }
})

it('filters before pagination and keeps the total for an empty page', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = openCollectionTables(db)
    db.exec(`INSERT INTO crawler_articles(id,siteId,sourceUrl,recordTitle,createdAt,collectionStatus,rewriteStatus,rewrittenContent,rewritePrompt,hasImages,content)
      VALUES ('a','s','https://example.org/a','A','1','collected','done','done','',0,'body'),
             ('b','s','https://example.org/b','B','2','collected','raw','','',0,'body'),
             ('c','s','https://example.org/c','C','3','filtered','done','done','',0,'body'),
             ('d','s','https://example.org/d','D','4','collected','done','done','',1,'body');
      INSERT INTO crawler_article_images VALUES ('d',0,'https://example.org/i','/tmp','i','pending',NULL)`)
    const filter = { keyword: '', contentStatus: 'all', rewriteStatus: 'done' } as const
    expect(store.pageArticles(1,1,filter)).toMatchObject({ items: [{ id: 'a' }], total: 1 })
    expect(store.pageArticles(2,1,filter)).toMatchObject({ items: [], total: 1 })
  } finally { db.close() }
})
