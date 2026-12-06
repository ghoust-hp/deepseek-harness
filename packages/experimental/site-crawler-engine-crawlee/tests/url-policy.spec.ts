import { describe, expect, it } from 'vitest'
import { assertSafeUrl, resolveAssetPath } from '../src/url-policy.ts'

const publicResolver = async (): Promise<readonly string[]> => ['203.0.113.10']
describe('assertSafeUrl', () => {
  it('accepts an allowlisted public HTTP target', async () => {
    await expect(assertSafeUrl('https://downloads.example/app', { allowedHosts: ['downloads.example'], resolveAddresses: publicResolver })).resolves.toBeInstanceOf(URL)
  })
  it('restricts rotating CDN names to the specified DNS zone and public addresses', async () => {
    const policy = { allowedHosts: [], cdnDomains: ['tcdnos.com'], resolveAddresses: publicResolver }
    await expect(assertSafeUrl('https://imtt.edge.tcdnos.com/app.apk', policy)).resolves.toBeInstanceOf(URL)
    await expect(assertSafeUrl('https://not-tcdnos.com/app.apk', policy)).rejects.toMatchObject({ code: 'host-not-allowed' })
    await expect(assertSafeUrl('https://edge.tcdnos.com/app.apk', { ...policy, resolveAddresses: async () => ['127.0.0.1'] })).rejects.toMatchObject({ code: 'private-address' })
  })
  it('rejects protocols, credentials, foreign hosts, and private DNS answers', async () => {
    await expect(assertSafeUrl('file:///etc/passwd', { allowedHosts: ['downloads.example'], resolveAddresses: publicResolver })).rejects.toMatchObject({ code: 'unsupported-protocol' })
    await expect(assertSafeUrl('https://user:secret@downloads.example/app', { allowedHosts: ['downloads.example'], resolveAddresses: publicResolver })).rejects.toMatchObject({ code: 'credentials-forbidden' })
    await expect(assertSafeUrl('https://other.example/app', { allowedHosts: ['downloads.example'], resolveAddresses: publicResolver })).rejects.toMatchObject({ code: 'host-not-allowed' })
    await expect(assertSafeUrl('https://downloads.example/app', { allowedHosts: ['downloads.example'], resolveAddresses: async () => ['127.0.0.1'] })).rejects.toMatchObject({ code: 'private-address' })
  })
})
describe('resolveAssetPath', () => {
  it('keeps output below the configured root', () => {
    expect(resolveAssetPath('/tmp/assets', 'site/app.apk')).toBe('/tmp/assets/site/app.apk')
    expect(() => resolveAssetPath('/tmp/assets', '../escape.apk')).toThrow(/escapes/)
  })
})
