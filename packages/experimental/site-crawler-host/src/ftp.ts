/** FTP settings live in the credential provider. Each directory operation owns its connection. */
import { createHash, randomUUID } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import { isAbsolute, posix, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { Client, FTPError } from 'basic-ftp'
import { credentialKey, type CredentialProvider, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { ftpConnectionSchema, type ApkDestination, type ResourceRecord, type FtpConnection, type FtpId, type FtpSummary, type SiteCrawlerFtp } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

const scope = 'site-crawler-host'
const keyFor = (id: FtpId) => credentialKey(scope, `ftp-${id}`)
function read(record: CredentialRecord | undefined) {
  if (!record) return undefined
  if (record.kind !== 'grant') throw new Error('FTP 配置格式无效')
  return ftpConnectionSchema.parse(record.payload)
}
function publicProfile({ password, ...profile }: FtpConnection): FtpSummary {
  return { ...profile, hasPassword: Boolean(password) }
}
function resolvePassword(draft: FtpConnection, saved: FtpConnection | undefined): FtpConnection {
  if (draft.password !== undefined || !saved?.password) return draft
  if (draft.host !== saved.host || draft.port !== saved.port || draft.username !== saved.username || draft.secure !== saved.secure) {
    throw new Error('连接地址、协议或账号已更改，请重新输入密码')
  }
  return { ...draft, password: saved.password }
}

/** Manages saved servers and lists the selected server's files over a passive connection. */
export class FtpConnections implements SiteCrawlerFtp {
  constructor(private readonly credentials: CredentialProvider, private readonly timeout: () => number, private readonly lifetime: AbortSignal) {}

  async list() {
    const records = await this.credentials.listRecords()
    const saved = await Promise.all(records.filter(row => row.key.startsWith(scope + '/ftp-')).map(async row => read(await this.credentials.readRecord(row.key))))
    return saved.flatMap(profile => profile ? [publicProfile(profile)] : []).sort((a, b) => a.name.localeCompare(b.name))
  }

  async save(connection: FtpConnection) {
    const record = await this.credentials.modifyRecord(keyFor(connection.id), async previous => ({
      kind: 'grant', payload: resolvePassword(connection, read(previous)),
    }))
    const saved = read(record)
    if (!saved) throw new Error('FTP 配置保存失败')
    return publicProfile(saved)
  }

  remove(id: FtpId) { return this.credentials.deleteRecord(keyFor(id)) }

  async test(connection: FtpConnection) {
    const saved = read(await this.credentials.readRecord(keyFor(connection.id)))
    await this.directory(resolvePassword(connection, saved), [])
  }

  async browse(id: FtpId, path: readonly string[]) {
    const profile = read(await this.credentials.readRecord(keyFor(id)))
    if (!profile) throw new Error('FTP 配置已删除')
    return this.directory(profile, path)
  }

  private async directory(profile: FtpConnection, path: readonly string[]) {
    return this.inDirectory(profile, path, async client => {
      const files = await client.list()
      return files.map(file => ({
        name: file.name, kind: file.isDirectory ? 'directory' as const : file.isSymbolicLink ? 'link' as const : 'file' as const,
        size: file.size, modifiedAt: file.modifiedAt?.toISOString() ?? (file.rawModifiedAt || null),
      })).sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name))
    })
  }

  async uploadApk(destination: ApkDestination, resource: ResourceRecord, preserveFilename = false): Promise<string> {
    const profile = read(await this.credentials.readRecord(keyFor(destination.ftpId)))
    if (!profile || profile.root !== destination.root) throw new Error('FTP 配置已删除或起始目录已变更，请重新选择上传位置')
    if ((resource.kind !== 'apk' && resource.kind !== 'xapk') || !isAbsolute(resource.storageRoot) || !/^[a-f0-9]{64}$/u.test(resource.sha256)) {
      throw new Error('APK 资源记录无效')
    }
    const root = await realpath(resource.storageRoot)
    const file = await realpath(resolve(root, resource.relativePath))
    const child = relative(root, file)
    if (!child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep)) throw new Error('APK 文件超出采集目录')
    const name = preserveFilename ? posix.basename(resource.relativePath.replaceAll('\\', '/')) : resource.sha256 + '.' + resource.kind
    if (!name || /[\r\n\0]/u.test(name) || !name.toLowerCase().endsWith('.' + resource.kind)) throw new Error('APK 文件名无效')
    return this.inDirectory(profile, destination.directory, async client => {
      const temp = '.apk-' + randomUUID() + '.part'
      const handle = await open(file, 'r')
      let attempted = false
      try {
        const stat = await handle.stat()
        if (!stat.isFile() || stat.size !== resource.sizeBytes || !stat.size) throw new Error('APK 本地文件大小与采集记录不符')
        const hash = createHash('sha256')
        const input = handle.createReadStream({ autoClose: false })
        const verified = Readable.from((async function* () {
          for await (const chunk of input) { hash.update(chunk); yield chunk }
        })())
        try {
          attempted = true
          await client.uploadFrom(verified, temp)
        } finally {
          input.destroy()
          verified.destroy()
        }
        if (hash.digest('hex') !== resource.sha256 || await client.size(temp) !== resource.sizeBytes) throw new Error('APK 文件校验失败')
        await client.rename(temp, name)
        return posix.join(profile.root, ...destination.directory, name)
      } catch (error) {
        if (attempted && !client.closed) await client.remove(temp, true)
        throw error
      } finally { await handle.close() }
    }, true)
  }

  private async inDirectory<T>(profile: FtpConnection, path: readonly string[], operation: (client: Client) => Promise<T>, upload = false) {
    const timeoutMs = this.timeout()
    const signal = upload ? this.lifetime : AbortSignal.any([this.lifetime, AbortSignal.timeout(timeoutMs)])
    signal.throwIfAborted()
    const client = new Client(timeoutMs, { allowSeparateTransferHost: false })
    const close = () => client.close()
    signal.addEventListener('abort', close, { once: true })
    try {
      await client.access({ host: profile.host, port: profile.port, user: profile.username, password: profile.password ?? '', secure: profile.secure })
      await client.cd(profile.root)
      for (const part of path) await client.cd(part)
      return await operation(client)
    } catch (error) {
      if (signal.aborted) throw new Error('FTP 请求已中止或超时')
      if (error instanceof FTPError) {
        if (error.code === 530) throw new Error('FTP 登录失败，请检查用户名和密码（530）')
        if (error.code === 550) throw new Error(upload ? 'FTP 目标目录或文件不可写（550）' : 'FTP 目录不存在或没有读取权限（550）')
        throw new Error(`FTP 服务器返回错误 ${error.code}`)
      }
      if (upload) throw error
      throw new Error('FTP 连接失败，请检查主机、端口、协议及网络')
    } finally {
      signal.removeEventListener('abort', close)
      client.close()
    }
  }
}
