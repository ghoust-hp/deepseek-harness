---
kind: upgrade-guide
description: "站点采集元数据查询改为读取业务字段和 id 主键。"
---

# 查询站点采集元数据字段

[English](guide.md) | 中文

## 变更

采集器存储版本 4 沿用元数据表名，每个顶层属性单独存储。已保存的 SQL 如读取旧 key 或 value 列，需要更新。

## 迁移

1. 关闭旧版采集进程，再用新版 Web 服务打开数据库。服务在同一事务中迁移历史元数据。
2. 已保存的查询改用 id 和业务字段。例如，运行 `SELECT id, name, status FROM u_site_crawler_tasks` 查看任务。
3. 确认 `SELECT version FROM units WHERE name='site_crawler'` 返回 4。如需退回旧版服务，使用升级前的备份。
