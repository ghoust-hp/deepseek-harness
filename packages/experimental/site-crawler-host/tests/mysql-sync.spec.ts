import { expect, it } from 'vitest'
import { FieldMappingId, SyncTargetId, type FieldMappingRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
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
