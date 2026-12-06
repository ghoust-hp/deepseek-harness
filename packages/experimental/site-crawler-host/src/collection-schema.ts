/** Executable SQLite schema for collected articles, their queued images and downloaded files. */
export const collectionSchema = `
CREATE TABLE IF NOT EXISTS crawler_articles (
  id TEXT PRIMARY KEY, taskId TEXT, runId TEXT, siteId TEXT NOT NULL, sourceUrl TEXT NOT NULL,
  recordTitle TEXT NOT NULL, createdAt TEXT NOT NULL,
  collectionStatus TEXT, filterReason TEXT, collectionError TEXT, downloadStatus TEXT,
  rewriteStatus TEXT NOT NULL, rewrittenContent TEXT NOT NULL, rewritePrompt TEXT NOT NULL,
  title TEXT, apptitle TEXT, apkname TEXT, apkpgname TEXT, seokeyword TEXT, keywords TEXT,
  catType TEXT, contentType TEXT, version TEXT, filesize TEXT, byteType TEXT, md5value TEXT,
  product TEXT, bah TEXT, thumb TEXT, content TEXT, downloadUrl TEXT,
  photos TEXT, extraFields TEXT, hasImages INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS crawler_article_source ON crawler_articles(siteId,sourceUrl);
CREATE INDEX IF NOT EXISTS crawler_article_task ON crawler_articles(taskId,collectionStatus,createdAt DESC);
CREATE INDEX IF NOT EXISTS crawler_article_status ON crawler_articles(collectionStatus,createdAt DESC);
CREATE INDEX IF NOT EXISTS crawler_article_created ON crawler_articles(createdAt DESC,id);
CREATE INDEX IF NOT EXISTS crawler_article_rewrite ON crawler_articles(rewriteStatus,createdAt DESC,id);
CREATE INDEX IF NOT EXISTS crawler_article_package ON crawler_articles(apkpgname);
CREATE TABLE IF NOT EXISTS crawler_article_images (
  articleId TEXT NOT NULL REFERENCES crawler_articles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, url TEXT NOT NULL, storageRoot TEXT NOT NULL,
  relativePath TEXT NOT NULL, status TEXT NOT NULL, error TEXT,
  PRIMARY KEY(articleId, position)
) STRICT;
CREATE TABLE IF NOT EXISTS crawler_resources (
  id TEXT PRIMARY KEY, runId TEXT NOT NULL, siteId TEXT NOT NULL, kind TEXT NOT NULL,
  sourceUrl TEXT NOT NULL, detailUrl TEXT NOT NULL, storageRoot TEXT NOT NULL,
  relativePath TEXT NOT NULL, sizeBytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
  watermarked INTEGER, createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS crawler_resource_article ON crawler_resources(siteId,detailUrl,kind);
CREATE INDEX IF NOT EXISTS crawler_resource_run ON crawler_resources(runId);
`
