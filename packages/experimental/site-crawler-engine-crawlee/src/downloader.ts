/** Size-limited, checksum-producing asset download. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, link, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname } from 'node:path'
import { assertSafeUrl, resolveAssetPath, type UrlPolicy } from './url-policy.ts'

export interface DownloadRequest {
  readonly url: string
  readonly assetRoot: string
  readonly relativePath: string
  readonly maxBytes: number
  readonly signal?: AbortSignal
  readonly policy: UrlPolicy
  readonly reuseIdentical?: boolean
  readonly validate?: (path: string) => Promise<void>
  readonly transform?: (path: string) => Promise<Buffer>
  readonly fetchImpl?: typeof fetch
}
export interface DownloadResult { readonly path: string; readonly sizeBytes: number; readonly sha256: string; readonly finalUrl: string }

async function safeUnlink(path: string): Promise<void> {
  try { await unlink(path) } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }
}

/** The download exceeded its byte budget before publication. */
export class DownloadLimitError extends Error {
  constructor() { super('Download exceeds the configured size limit') }
}

/** Download through validated redirects and publish only a complete file. */
export async function downloadResource(request: DownloadRequest): Promise<DownloadResult> {
  if (!Number.isSafeInteger(request.maxBytes) || request.maxBytes <= 0) throw new Error('Download limit must be a positive safe integer')
  const destination = resolveAssetPath(request.assetRoot, request.relativePath)
  await mkdir(dirname(destination), { recursive: true })
  const temporary = `${destination}.partial-${randomUUID()}`
  const fetchImpl = request.fetchImpl ?? fetch
  let current = await assertSafeUrl(request.url, request.policy)
  let response: Response | undefined
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    response = await fetchImpl(current, {
      redirect: 'manual',
      ...(request.signal ? { signal: request.signal } : {}),
    })
    if (response.status < 300 || response.status >= 400) break
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (!location) throw new Error('Redirect response omitted its location')
    current = await assertSafeUrl(new URL(location, current).href, request.policy)
    if (redirects === 5) throw new Error('Download exceeded the redirect limit')
  }
  if (!response?.ok || !response.body) throw new Error(`Download failed with HTTP ${response?.status ?? 'unknown'}`)
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > request.maxBytes) {
    await response.body.cancel()
    throw new DownloadLimitError()
  }
  const file = await open(temporary, 'wx')
  let hash = createHash('sha256')
  let sizeBytes = 0
  try {
    const reader = response.body.getReader()
    while (true) {
      const part = await reader.read()
      if (part.done) break
      sizeBytes += part.value.byteLength
      if (sizeBytes > request.maxBytes) {
        await reader.cancel('size limit exceeded')
        throw new DownloadLimitError()
      }
      hash.update(part.value)
      await file.writeFile(part.value)
    }
    await file.sync()
    await file.close()
    if (request.transform) {
      const transformed = await request.transform(temporary)
      if (transformed.byteLength > request.maxBytes) throw new Error('处理后的图片超过大小限制')
      request.signal?.throwIfAborted()
      const output = await open(temporary, 'w')
      try {
        await output.writeFile(transformed)
        await output.sync()
      } finally {
        await output.close()
      }
      sizeBytes = transformed.byteLength
      hash = createHash('sha256').update(transformed)
    }
    await request.validate?.(temporary)
    request.signal?.throwIfAborted()
    const sha256 = hash.digest('hex')
    try {
      await link(temporary, destination)
    } catch (error) {
      if (!request.reuseIdentical || !(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
      const existing = await open(destination, constants.O_RDONLY | constants.O_NOFOLLOW)
      try {
        const stored = createHash('sha256')
        for await (const chunk of existing.createReadStream({ autoClose: false })) stored.update(chunk)
        if (stored.digest('hex') !== sha256) throw new Error('同名安装包的内容不同，请检查包名和版本号')
      } finally {
        await existing.close()
      }
    }
    await safeUnlink(temporary)
    return { path: destination, sizeBytes, sha256, finalUrl: current.href }
  } catch (error) {
    await file.close().catch(() => undefined)
    await safeUnlink(temporary)
    throw error
  }
}
