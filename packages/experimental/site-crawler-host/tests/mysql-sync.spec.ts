import { expect, it } from 'vitest'
import { FieldMappingId, SyncTargetId, syncTargetRecordSchema, type FieldMappingRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { normalizeFieldMapping } from '../src/mysql-sync.ts'

const mapping: FieldMappingRecord = {
  id: FieldMappingId('mapping_1'),
  targetId: SyncTargetId('target_1'),
  table: 'v9_download_cg',
  fields: { catid: 'fields.catType', title: 'fields.title' },
  createdAt: '2026-11-16T00:00:00.000Z',
  updatedAt: '2026-11-16T00:00:00.000Z',
}

it('repairs the legacy text category mapping before MySQL synchronization', () => {
  expect(normalizeFieldMapping(mapping)).toEqual({
    ...mapping,
    fields: { catid: 'const:0', title: 'fields.title' },
  })
})

it('preserves an explicitly configured numeric category mapping', () => {
  const configured = { ...mapping, fields: { ...mapping.fields, catid: 'const:12' } }
  expect(normalizeFieldMapping(configured)).toBe(configured)
})

it('accepts existing target configurations and HTTP image origins', () => {
  const target = {
    id: mapping.targetId, name: 'Target', host: 'localhost', port: 3306,
    database: 'articles', username: 'sync', password: '',
    createdAt: mapping.createdAt, updatedAt: mapping.updatedAt,
  }
  expect(syncTargetRecordSchema.parse(target)).toEqual(target)
  expect(syncTargetRecordSchema.parse({ ...target, imageOrigin: 'http://pic.example.com/' }).imageOrigin)
    .toBe('http://pic.example.com/')
  expect(syncTargetRecordSchema.safeParse({ ...target, imageOrigin: 'https://pic.example.com/private' }).success)
    .toBe(false)
  expect(syncTargetRecordSchema.safeParse({ ...target, imageOrigin: 'ftp://pic.example.com' }).success)
    .toBe(false)
})
