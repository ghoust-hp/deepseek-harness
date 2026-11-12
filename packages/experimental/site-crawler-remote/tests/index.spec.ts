import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import SiteCrawlerRemote from '@deepseek-ai/dsh-experimental-site-crawler-remote'

describe('SiteCrawlerRemote', () => {
  it('publishes the complete transformed method set', () => {
    const service = new SiteCrawlerRemote(new Context())
    expect(remoteMethods(service).map(method => method.method)).toEqual([
      'snapshot', 'listRulesPage', 'saveSite', 'deleteSite', 'saveRule', 'saveRuleConfiguration', 'saveRuleRevision', 'deleteRule', 'saveTask', 'deleteTask',
      'testRule', 'testListSource', 'testDetailSource', 'runPythonRule', 'startTask', 'pauseTask', 'cancelTask', 'articlesFor', 'listArticlesPage', 'listTaskArticlesPage', 'deleteArticles', 'deleteArticlesWithImages', 'clearTaskArticles', 'saveArticleRewrite', 'listResourcesPage',
      'saveSyncTarget', 'deleteSyncTarget', 'testSyncTarget', 'listMysqlColumns', 'saveFieldMapping', 'deleteFieldMapping', 'syncArticles',
    ])
  })
})
