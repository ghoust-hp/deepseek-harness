import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloadResource } from '../src/downloader.ts'

const policy = { allowedHosts: ['downloads.example'], resolveAddresses: async (): Promise<readonly string[]> => ['203.0.113.10'] }
describe('downloadResource', () => {
  it('publishes a complete file with size and checksum', async () => {
    const root = await mkdtemp(join(tmpdir(), 'site-crawler-download-'))
    const result = await downloadResource({ url: 'https://downloads.example/app.apk', assetRoot: root, relativePath: 'apps/app.apk', maxBytes: 16,
      policy, fetchImpl: async () => new Response('apk-bytes', { status: 200 }) })
    expect(result.sizeBytes).toBe(9)
    expect(result.sha256).toHaveLength(64)
    await expect(readFile(result.path, 'utf8')).resolves.toBe('apk-bytes')
  })
  it('removes partial data when the limit is exceeded', async () => {
    const root = await mkdtemp(join(tmpdir(), 'site-crawler-download-'))
    await expect(downloadResource({ url: 'https://downloads.example/app.apk', assetRoot: root, relativePath: 'apps/app.apk', maxBytes: 3,
      policy, fetchImpl: async () => new Response('too-large', { status: 200 }) })).rejects.toThrow(/size limit/)
  })
})
