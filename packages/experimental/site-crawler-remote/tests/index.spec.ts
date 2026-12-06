import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import SiteCrawlerRemote from '@deepseek-ai/dsh-experimental-site-crawler-remote'

describe('SiteCrawlerRemote', () => {
  it('publishes the complete transformed method set', () => {
    const service = new SiteCrawlerRemote(new Context())
    expect(remoteMethods(service).map(method => method.method)).toEqual([
      'snapshot', 'pageSnapshot', 'listManagementPage', 'listRulesPage', 'saveSite', 'deleteSite', 'saveRule', 'saveRuleConfiguration', 'saveRuleRevision', 'deleteRule', 'saveTask', 'deleteTask',
      'testRule', 'testListSource', 'testDetailSource', 'buildAiRule', 'runPythonRule', 'startTask', 'pauseTask', 'cancelTask', 'articlesFor', 'listArticlesPage', 'listTaskArticlesPage', 'listRunArticles', 'deleteArticles', 'deleteArticlesWithImages', 'clearCollectedData', 'clearTaskArticles', 'rewriteArticle', 'listResourcesPage', 'deleteResource', 'openResourceDirectory', 'readResourceImage',
      'saveSyncTarget', 'deleteSyncTarget', 'testSyncTarget', 'listMysqlColumns', 'saveFieldMapping', 'deleteFieldMapping', 'syncArticles', 'getOverview', 'retryTaskImages', 'listFtpConnections', 'saveFtpConnection', 'deleteFtpConnection', 'testFtpConnection', 'browseFtpDirectory', 'getSystemSettings', 'saveSystemSettings', 'queryLocalData', 'readRewritePrompts', 'saveRewritePrompts', 'listMysqlCategories', 'saveSyncTask', 'deleteSyncTask', 'startSyncTask', 'getArticleSyncStatus', 'listSyncLogsPage',
    ])
  })
})
