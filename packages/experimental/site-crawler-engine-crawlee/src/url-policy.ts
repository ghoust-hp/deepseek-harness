/** SSRF and output-path policy applied before every request and redirect. */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { resolve, sep } from 'node:path'

export interface UrlPolicy {
  readonly allowedHosts?: readonly string[]
  /** Provider-controlled DNS zones used for rotating CDN edge names. */
  readonly cdnDomains?: readonly string[]
  readonly resolveAddresses?: (hostname: string) => Promise<readonly string[]>
}

export class UrlPolicyError extends Error {
  override readonly name = 'UrlPolicyError'
  constructor(readonly code: 'invalid-url' | 'unsupported-protocol' | 'credentials-forbidden' | 'host-not-allowed' | 'private-address', message: string, options?: ErrorOptions) {
    super(message, options)
  }
}

const defaultResolver = async (hostname: string): Promise<readonly string[]> =>
  (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address)

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  const [a, b] = parts
  if (parts.length !== 4 || a === undefined || b === undefined) return true
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || a >= 224
}

function isPrivateIpv6(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0] ?? ''
  return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') ||
    normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb') ||
    normalized.startsWith('ff')
}

function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  return family === 4 ? isPrivateIpv4(address) : family === 6 ? isPrivateIpv6(address) : true
}

/** Validate protocol, host allowlist, credentials, and every resolved address. */
export async function assertSafeUrl(raw: string, policy: UrlPolicy): Promise<URL> {
  let url: URL
  try { url = new URL(raw) } catch (error) {
    throw new UrlPolicyError('invalid-url', 'The target URL is invalid', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UrlPolicyError('unsupported-protocol', 'Only HTTP and HTTPS targets are supported')
  if (url.username || url.password) throw new UrlPolicyError('credentials-forbidden', 'Credentials must not be embedded in target URLs')
  const hostname = url.hostname.toLowerCase()
  if (policy.allowedHosts && !policy.allowedHosts.some(host => hostname === host.toLowerCase()) &&
    !policy.cdnDomains?.some(domain => hostname.endsWith(`.${domain}`))) {
    throw new UrlPolicyError('host-not-allowed', `Host ${url.hostname} is not configured for this site`)
  }
  const addresses = isIP(url.hostname) ? [url.hostname] : await (policy.resolveAddresses ?? defaultResolver)(url.hostname)
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new UrlPolicyError('private-address', `Host ${url.hostname} resolves to a non-public address`)
  return url
}

/** Resolve an asset-relative path and reject absolute or escaping paths. */
export function resolveAssetPath(root: string, relativePath: string): string {
  if (!relativePath || relativePath.includes('\0')) throw new Error('Asset path is empty or invalid')
  const rootPath = resolve(root)
  const target = resolve(rootPath, relativePath)
  if (target !== rootPath && !target.startsWith(`${rootPath}${sep}`)) throw new Error('Asset path escapes the configured root')
  if (target === rootPath) throw new Error('Asset path must name a file')
  return target
}
