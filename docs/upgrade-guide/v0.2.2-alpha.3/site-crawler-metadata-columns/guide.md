---
kind: upgrade-guide
description: "Site crawler metadata queries now use business columns and an id primary key."
---

# Querying site crawler metadata columns

English | [中文](guide.zh.md)

## Change

Crawler storage version 4 preserves the metadata table names and stores each top-level property in its own column. Saved SQL that reads the old key or value column needs updating.

## Migration

1. Close older crawler processes before opening the database with the updated Web service. The service migrates historical metadata in one transaction.
2. Update saved queries to use id and the business columns. For example, run `SELECT id, name, status FROM u_site_crawler_tasks` to list tasks.
3. Check that `SELECT version FROM units WHERE name='site_crawler'` returns 4. Use a pre-upgrade backup if reverting to an older service.
