import { describe, expect, it } from 'vitest'
import { fetchHtml } from '../src/index.ts'

const policy = {
  allowedHosts: ['downloads.example'],
  resolveAddresses: async (): Promise<readonly string[]> => ['93.184.216.34'],
}

describe('fetchHtml', () => {
  it('reads a bounded public response', async () => {
    const fetchImpl: typeof fetch = async () => new Response('<h1>App</h1>', { status: 200 })
    await expect(fetchHtml('https://downloads.example/app', policy, 1024, undefined, fetchImpl)).resolves.toEqual({
      html: '<h1>App</h1>', finalUrl: 'https://downloads.example/app',
    })
  })

  it('rejects a redirect outside the site allowlist before fetching it', async () => {
    let requests = 0
    const fetchImpl: typeof fetch = async () => {
      requests += 1
      return new Response(null, { status: 302, headers: { location: 'https://evil.example/file' } })
    }
    await expect(fetchHtml('https://downloads.example/app', policy, 1024, undefined, fetchImpl)).rejects.toThrow(/not configured/)
    expect(requests).toBe(1)
  })

  it('rejects an oversized streamed body', async () => {
    const fetchImpl: typeof fetch = async () => new Response('x'.repeat(2048), { status: 200 })
    await expect(fetchHtml('https://downloads.example/app', policy, 1024, undefined, fetchImpl)).rejects.toThrow(/size limit/)
  })
})
