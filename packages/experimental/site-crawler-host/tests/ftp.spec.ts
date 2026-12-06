import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import { ftpConnectionSchema, ftpPathSchema } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import { FtpConnections } from '../src/ftp.ts'

it('keeps FTP passwords with their server identity and returns only public profile fields', async () => {
  const credentials = new MemoryCredentials(new Context())
  const service = new FtpConnections(credentials, () => 1000, new AbortController().signal)
  const profile = ftpConnectionSchema.parse({
    id: randomUUID(), name: 'Images', host: 'localhost', port: 21, secure: false, username: 'images', root: '/',
  })
  const summary = await service.save({ ...profile, password: 'fixture' })
  expect(summary).toEqual({ ...profile, hasPassword: true })
  await expect(service.save({ ...profile, name: 'Downloads' })).resolves.toMatchObject({ hasPassword: true })
  for (const change of [{ host: 'other.example' }, { port: 990 }, { secure: true }, { username: 'other' }]) {
    await expect(service.test({ ...profile, ...change })).rejects.toThrow('请重新输入密码')
    await expect(service.save({ ...profile, ...change })).rejects.toThrow('请重新输入密码')
  }
  const next = await service.save({ ...profile, host: 'other.example', password: 'replacement' })
  expect(await service.list()).toEqual([next])
  await service.remove(profile.id)
  expect(await service.list()).toEqual([])
  await expect(service.browse(profile.id, [])).rejects.toThrow('FTP 配置已删除')
})

it('accepts nested directory names and rejects parent traversal and multiline FTP parameters', () => {
  expect(ftpPathSchema.parse(['2026', '截图 01'])).toEqual(['2026', '截图 01'])
  for (const part of ['..', '.', '/absolute', 'one/two', 'two\r\nlines']) {
    expect(ftpPathSchema.safeParse([part]).success).toBe(false)
  }
})
