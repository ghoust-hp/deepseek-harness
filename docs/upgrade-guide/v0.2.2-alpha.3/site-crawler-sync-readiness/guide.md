---
kind: upgrade-guide
description: "Site crawler synchronization requires completed rewrites and image downloads."
---

# Site crawler synchronization requires completed rewrites

English | [中文](guide.zh.md)

## Change

Site crawler previously allowed a synchronization task to include articles with no rewrite. Now both `siteCrawler/startSyncTask` and `siteCrawler/syncArticles` require a successfully collected original body, completed registered image downloads, and a non-empty rewrite saved with `rewriteStatus: done`. Rewriting also waits for registered images to finish downloading.

Body images use stored local files in Harness. MySQL synchronization replaces their links with the target's configured image origin and the file path under `/uploadfile/`. If either a body image resource or the target image origin is missing, the article fails synchronization.

Gallery mapping now publishes images in the order recorded in `photos`. Custom clients calling `siteCrawler/testDetailSource` must supply the saved `rule`. Pass `rewriteStatus` to `siteCrawler/listArticlesPage`, using `all` for every state.

## Migration

1. In **Collection tasks**, retry failed articles or image downloads until their collection is complete.
2. In **AI rewrite**, finish and save the rewrites for the articles you intend to send.
3. In **Data source setup**, set **Image origin** for targets receiving bodies with images. Make the downloaded images available on that server under `/uploadfile/`, preserving the saved paths.
4. In **Data synchronization**, select the intended articles or batch and confirm the category mappings before starting the task. Confirm the sync log contains the completed rewrites you selected.
