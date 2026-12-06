---
kind: upgrade-guide
description: "站点采集在同步前要求完成仿写和图片下载。"
---

# 站点采集在同步前要求完成仿写

[English](guide.md) | 中文

## 变更

站点采集此前允许同步任务纳入尚未仿写的文章。现在 `siteCrawler/startSyncTask` 和 `siteCrawler/syncArticles` 都要求原始正文采集成功、已登记图片下载完成，以及保存了非空的仿写正文且 `rewriteStatus: done`。仿写也需要等已登记的图片下载完成。

Harness 使用本地已下载的文件预览正文图片。同步到 MySQL 时，正文图片链接改为目标配置的图片域名和对应文件在 `/uploadfile/` 下的路径。如果正文图片缺少本地资源或目标未配置图片域名，该条记录同步失败。

组图映射现在按采集字段 `photos` 的顺序写入目标库。自定义客户端调用 `siteCrawler/testDetailSource` 时需传入保存的 `rule`，调用 `siteCrawler/listArticlesPage` 时需传入 `rewriteStatus`，全部状态使用 `all`。

## 迁移

1. 在「采集任务」重试正文采集或图片下载失败的任务，直到采集完成。
2. 在「AI 仿写」中完成并保存准备同步的文章。
3. 含有正文图片的文章要同步到目标库时，先在「数据源配置」中设置「图片域名」，并在图片服务器的 `/uploadfile/` 下按保存的路径提供图片。
4. 在「数据同步」选择要同步的文章或批次，核对栏目映射后启动任务。在同步日志中确认所选已仿写文章的同步结果。
