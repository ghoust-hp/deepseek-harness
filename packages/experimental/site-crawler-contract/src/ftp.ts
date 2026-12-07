/** Stored FTP connections and explicitly selected APK upload destinations. */
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { ResourceRecord } from './index.ts'
import { z } from 'zod'

export type FtpId = Branded<'FtpId'>
export const ftpIdSchema = z.uuid().transform(value => brandString<FtpId>(value))
const singleLine = z.string().regex(/^[^\r\n\0]*$/u)
const directoryName = z.string().min(1).max(255).regex(/^[^/\\\r\n\0]+$/u).refine(name => name !== '.' && name !== '..')
export const ftpPathSchema = z.array(directoryName).max(128)
export const ftpConnectionSchema = z.object({
  id: ftpIdSchema,
  name: z.string().trim().min(1).max(120),
  host: z.string().trim().pipe(z.union([z.hostname(), z.ipv4(), z.ipv6()])),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: singleLine.min(1).max(255),
  root: singleLine.min(1).max(2048).refine(path => path.startsWith('/') && !path.split('/').includes('..')),
  password: singleLine.max(4096).optional(),
}).strict()
export const apkDestinationSchema = z.object({
  ftpId: ftpIdSchema, root: ftpConnectionSchema.shape.root, directory: ftpPathSchema.readonly(),
}).strict()
export type ApkDestination = z.infer<typeof apkDestinationSchema>
export type FtpConnection = z.infer<typeof ftpConnectionSchema>
export type FtpSummary = Omit<FtpConnection, 'password'> & { hasPassword: boolean }
export interface FtpEntry {
  readonly name: string
  readonly kind: 'directory' | 'file' | 'link'
  readonly size: number
  readonly modifiedAt: string | null
}
export interface SiteCrawlerFtp {
  list(): Promise<FtpSummary[]>
  save(connection: FtpConnection): Promise<FtpSummary>
  remove(id: FtpId): Promise<void>
  test(connection: FtpConnection): Promise<void>
  /** Upload the recorded APK and return its absolute path on the selected server. */
  uploadApk(destination: ApkDestination, resource: ResourceRecord, preserveFilename?: boolean): Promise<string>
  browse(id: FtpId, path: readonly string[]): Promise<FtpEntry[]>
}
declare module '@deepseek-ai/cordis' {
  interface Context {
    siteCrawlerFtp: SiteCrawlerFtp
  }
}
