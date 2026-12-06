// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useCrawlerPage } from '../navigation.ts'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ResourceId, ArticleId, FieldMappingId, RuleId, RuleRevisionId, SiteId, SyncTargetId, SyncTaskId, TaskId, TaskRunId, SITE_CRAWLER_CONTRACT_VERSION, type AiExtraction, type AiRuleRequest, type PythonRuleRunRequest, type CrawlerSystemSettings, type ArticleRecord, type FieldMappingRecord, type MysqlCategory, type MysqlColumn, type ResourceRecord, type RuleRecord, type RuleRevisionRecord, type SiteRecord, type SyncLogPage, type SyncRunRecord, type SyncTargetRecord, type SyncTargetSummary, type SyncTaskRecord, type TaskRecord, type TaskRunRecord, type TaskArticleQuery } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { formatFileSize } from '../format-file-size.ts'
import type { SiteCrawlerRemoteClient } from '../remote.ts'

export type WmPos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
export const WM_LABEL: Record<WmPos, string> = {
  tl: '左上', tc: '上中', tr: '右上', ml: '左中', mc: '居中', mr: '右中', bl: '左下', bc: '下中', br: '右下',
}

export type Site = { id: string; revision: number; name: string; url: string; note: string; enabled: boolean; watermark?: string; watermarkName?: string; wmPos: WmPos; createdAt: string; updatedAt: string }

export type DetailField = { key: string; label: string; selector: string; multiple: boolean }
export type ListSource = {
  type: 'api' | 'address' | 'click'
  url: string
  titleRule: string
  detailUrlRule: string
  firstPageUrl?: string
  nextPageSelector?: string
}
export type ListRule = {
  id: string; siteId: string; type: 'list'; name: string
  source: ListSource
  tested: boolean; updatedAt: string; code?: string; extraction?: AiExtraction; manualPython?: boolean
}
export type DetailRule = {
  id: string; siteId: string; type: 'detail'; name: string; sampleUrl: string; contentType?: 'software' | 'game'; fields: DetailField[]; tested: boolean; updatedAt: string; code?: string; extraction?: AiExtraction; manualPython?: boolean
}
export type Rule = ListRule | DetailRule

export type TaskStatus = Exclude<TaskRecord['status'], 'queued' | 'completed' | 'interrupted'> | 'pending' | 'done'
export type Task = {
  id: string; revision: number; name: string; siteId: string; startPage: number; endPage: number; watermark: boolean
  maxSizeMb?: number | null; matchYyb?: boolean; skipped?: number
  storageRoot: string
  listRuleId: string; detailRuleId: string; status: TaskStatus; collected: number; total: number; retries: number
  error?: string; createdAt: string
}

export type Resource = { id: string; siteId: string; taskId?: string; runId?: string; kind: 'image' | 'apk' | 'json'; name: string; size: string; path: string; url?: string; detailUrl?: string; watermarked: boolean; time: string }
export type Article = { id: string; taskId?: string; images?: ArticleRecord['images']; collectionStatus?: ArticleRecord['collectionStatus']; collectionError?: string; filterReason?: string | undefined; downloadStatus?: ArticleRecord['downloadStatus']; siteId: string; runId?: string; title: string; version: string; sourceUrl: string; fields: Readonly<Record<string, string | readonly string[]>>; rewritten?: string; status: 'raw' | 'rewriting' | 'done'; score?: number; promptVersion?: string; time: string }
export type PromptVersion = { id: string; name: string; content: string; note: string; createdAt: string }
export type Proxy = { id: string; protocol: 'HTTP' | 'HTTPS' | 'SOCKS5'; host: string; port: string; user: string; enabled: boolean; status: 'ok' | 'fail' | 'unknown' | 'testing'; latency?: number }

let seq = 100
export const uid = (p = 'id') => `${p}_${++seq}`
export const now = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export const wmSvg = (text: string) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="200" height="60" rx="10" fill="#1f2329" fill-opacity="0.72"/><text x="100" y="38" font-family="Arial" font-size="22" font-weight="700" fill="#fff" text-anchor="middle">${text}</text></svg>`,
  )

export const IMG = [
  'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&q=70',
  'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=800&q=70',
  'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=800&q=70',
  'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?w=800&q=70',
]

export const FIXED_DETAIL_FIELD_META = [
  ['title', 'SEO 标题'], ['seokeyword', 'SEO 关键字'], ['apptitle', 'APP名称'], ['thumb', '缩略图地址'],
  ['keywords', '关键词'], ['apkname', '软件名'], ['apkpgname', '包名'],
  ['md5value', 'MD5'], ['product', '厂商'], ['version', '版本号'], ['filesize', '大小'],
  ['byteType', '大小类别'], ['bah', '备案号'], ['catType', '类别'], ['photos', '介绍组图'], ['content', '采集内容'],
] as const

export const DEFAULT_DETAIL_FIELDS: DetailField[] = FIXED_DETAIL_FIELD_META.map(([key, label]) => ({
  key, label, selector: key, multiple: false,
}))

const seedSites: Site[] = [
  { id: 's1', name: 'APKPure', url: 'https://apkpure.com', note: '主力游戏源，XAPK 较多', watermark: wmSvg('SOFT.CN'), watermarkName: 'soft-logo.png', wmPos: 'br', createdAt: '2025-05-02 10:12' },
  { id: 's2', name: 'Uptodown', url: 'https://uptodown.com', note: '工具类 APK，多语言', watermark: wmSvg('SOFT.CN'), watermarkName: 'soft-logo.png', wmPos: 'tr', createdAt: '2025-05-06 14:30' },
  { id: 's3', name: '豌豆荚', url: 'https://www.wandoujia.com', note: '需控制频率，易 429', wmPos: 'br', createdAt: '2025-05-10 09:01' },
]

const seedRules: Rule[] = [
  { id: 'r1', siteId: 's1', type: 'list', name: 'APKPure 游戏列表', source: { type: 'click', url: 'https://apkpure.com/game?page={page}', titleRule: '.p1::text', detailUrlRule: 'a.dd::attr(href)' }, tested: true, updatedAt: '2025-05-20 11:20' },
  { id: 'r2', siteId: 's1', type: 'detail', name: 'APKPure 详情页', sampleUrl: 'https://apkpure.com/pubg-mobile/com.tencent.ig', fields: DEFAULT_DETAIL_FIELDS, tested: true, updatedAt: '2025-05-20 11:26' },
  { id: 'r3', siteId: 's2', type: 'list', name: 'Uptodown 工具列表', source: { type: 'click', url: 'https://uptodown.com/android/tools/{page}', titleRule: '.name::text', detailUrlRule: 'a::attr(href)' }, tested: true, updatedAt: '2025-05-21 16:02' },
  { id: 'r4', siteId: 's2', type: 'detail', name: 'Uptodown 详情页', sampleUrl: 'https://telegram.en.uptodown.com/android', fields: DEFAULT_DETAIL_FIELDS.map(f => ({ ...f })), tested: false, updatedAt: '2025-05-21 16:10' },
]

const seedTasks: Task[] = [
  { id: 't1', name: 'APKPure 游戏 1-20 页', siteId: 's1', entryUrl: 'https://apkpure.com/game', startPage: 1, endPage: 20, watermark: true, listRuleId: 'r1', detailRuleId: 'r2', status: 'running', collected: 212, total: 480, retries: 0, createdAt: '2025-05-22 09:00' },
  { id: 't2', name: 'Uptodown 工具 1-5 页', siteId: 's2', entryUrl: 'https://uptodown.com/android/tools', startPage: 1, endPage: 5, watermark: true, listRuleId: 'r3', detailRuleId: 'r4', status: 'failed', collected: 31, total: 120, retries: 1, error: '详情页 403 Forbidden：代理 IP 被封禁', createdAt: '2025-05-22 08:20' },
  { id: 't3', name: 'APKPure 游戏 21-30 页', siteId: 's1', entryUrl: 'https://apkpure.com/game', startPage: 21, endPage: 30, watermark: false, listRuleId: 'r1', detailRuleId: 'r2', status: 'done', collected: 240, total: 240, retries: 0, createdAt: '2025-05-21 22:00' },
]

const APPS = [
  { t: 'PUBG MOBILE', v: '3.4.0', d: 'PUBG MOBILE is the original battle royale game on mobile. 100 players parachute onto a remote 8x8 km island for a winner-takes-all showdown. Players have to locate and scavenge their own weapons, vehicles and supplies. Download PUBG MOBILE APK now from APKPure!' },
  { t: 'Telegram', v: '11.2.1', d: 'Telegram is a messaging app with a focus on speed and security. It is super-fast, simple and free. You can use Telegram on all your devices at the same time — your messages sync seamlessly across any number of your phones, tablets or computers.' },
  { t: 'CapCut', v: '12.8.0', d: 'CapCut is a free all-in-one video editing app that helps you create incredible videos. Besides basic video editing functions, CapCut offers advanced features including keyframe animation, smooth slow-motion, chroma key and stabilization.' },
  { t: 'Genshin Impact', v: '5.1.0', d: 'Step into Teyvat, a vast world teeming with life and flowing with elemental energy. You and your sibling arrived here from another world. Separated by an unknown god, stripped of your powers, you embark on a journey to find answers.' },
  { t: 'WPS Office', v: '18.5.2', d: 'WPS Office is the smallest size office suite for Android devices. It is free and fully compatible with Microsoft Word, Excel, PowerPoint, Google Doc and Adobe PDF format. Download from APKPure now.' },
]

const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '-')

export function rewriteText(title: string, version: string) {
  return `《${title}》是一款口碑与人气兼具的热门应用，凭借流畅的操作体验和持续的内容更新，积累了大量忠实用户。\n\n本次更新至 ${version} 版本，进一步优化了性能表现与兼容性，修复了已知问题，整体运行更加稳定。无论是新用户还是老玩家，都能快速上手并获得良好的使用体验。\n\n本站提供 ${title} 最新安卓版安装包，已通过安全检测，无捆绑、无广告插件，支持高速下载。`
}

const seedArticles: Article[] = APPS.map((a, i) => ({
  id: `a${i}`, siteId: i === 1 ? 's2' : 's1', title: a.t, version: a.v,
  sourceUrl: `https://apkpure.com/${slug(a.t)}`, fields: { content: a.d },
  status: i === 1 ? 'done' : 'raw',
  ...(i === 1 ? { rewritten: rewriteText(a.t, a.v), score: 91, promptVersion: 'v2.0' } : {}),
  time: '2025-05-22 09:1' + i,
}))

const seedResources: Resource[] = APPS.slice(0, 4).flatMap((a, i) => [
  { id: `ri${i}`, siteId: 's1', taskId: 't3', kind: 'image' as const, name: 'icon_512.webp', size: '42 KB', path: `/data/crawler/apkpure/${slug(a.t)}/icon_512.webp`, url: IMG[i], watermarked: false, time: '2025-05-22 08:4' + i },
  { id: `rs${i}`, siteId: 's1', taskId: 't3', kind: 'image' as const, name: 'screenshot_01.webp', size: '268 KB', path: `/data/crawler/apkpure/${slug(a.t)}/screenshot_01.webp`, url: IMG[(i + 1) % 4], watermarked: true, time: '2025-05-22 08:4' + i },
  { id: `ra${i}`, siteId: 's1', taskId: 't3', kind: 'apk' as const, name: `${slug(a.t)}_${a.v}.apk`, size: ['1.21 GB', '68.4 MB', '212 MB', '398 MB'][i], path: `/data/crawler/apkpure/${slug(a.t)}/${slug(a.t)}_${a.v}.apk`, watermarked: false, time: '2025-05-22 08:4' + i },
  { id: `rj${i}`, siteId: 's1', taskId: 't3', kind: 'json' as const, name: 'detail.json', size: '6 KB', path: `/data/crawler/apkpure/${slug(a.t)}/detail.json`, watermarked: false, time: '2025-05-22 08:4' + i },
])

const seedProxies: Proxy[] = [
  { id: 'x1', protocol: 'HTTP', host: '103.152.112.14', port: '8080', user: 'crawler', enabled: true, status: 'ok', latency: 128 },
  { id: 'x2', protocol: 'SOCKS5', host: '45.77.21.198', port: '1080', user: '', enabled: true, status: 'ok', latency: 212 },
  { id: 'x3', protocol: 'HTTPS', host: '182.92.66.3', port: '3128', user: 'crawler', enabled: false, status: 'fail' },
]

function displayTime(value: string): string {
  return new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}

function articleFromRecord(article: ArticleRecord): Article {
  return {
    id: article.id, taskId: article.taskId ?? undefined, images: article.images, collectionStatus: article.collectionStatus, collectionError: article.collectionError, filterReason: article.filterReason, downloadStatus: article.downloadStatus, siteId: article.siteId, runId: article.runId ?? undefined, title: article.title,
    version: typeof article.fields.version === 'string' ? article.fields.version : '',
    sourceUrl: article.sourceUrl, fields: article.fields, status: article.rewriteStatus,
    rewritten: article.rewrittenContent || undefined, promptVersion: article.rewritePrompt || undefined, time: displayTime(article.createdAt),
  }
}

function resourceFromRecord(resource: ResourceRecord): Resource {
  return {
    id: resource.id, siteId: resource.siteId, runId: resource.runId, kind: resource.kind === 'xapk' ? 'apk' : resource.kind,
    name: resource.relativePath.split('/').at(-1) ?? resource.relativePath,
    size: formatFileSize(resource.sizeBytes), path: resource.relativePath, url: resource.sourceUrl, detailUrl: resource.detailUrl,
    watermarked: resource.watermarked ?? false, time: displayTime(resource.createdAt),
  }
}

function siteFromRecord(site: SiteRecord): Site {
  return {
    id: site.id, revision: site.revision, name: site.name, url: site.baseUrl, note: site.notes, enabled: site.enabled,
    watermark: site.watermarkDataUrl, watermarkName: site.watermarkName, wmPos: site.watermarkPosition ?? 'br',
    createdAt: displayTime(site.createdAt), updatedAt: site.updatedAt,
  }
}

function siteToRecord(site: Site): SiteRecord {
  const url = new URL(site.url)
  const created = Date.parse(site.createdAt.includes('T') ? site.createdAt : `${site.createdAt.replace(' ', 'T')}:00+08:00`)
  const updated = Date.parse(site.updatedAt)
  return {
    id: SiteId(site.id), revision: site.revision, name: site.name, baseUrl: url.href, allowedHosts: [url.hostname],
    notes: site.note, enabled: site.enabled, ...(site.watermark ? { watermarkDataUrl: site.watermark } : {}),
    ...(site.watermarkName ? { watermarkName: site.watermarkName } : {}), watermarkPosition: site.wmPos,
    createdAt: Number.isNaN(created) ? new Date().toISOString() : new Date(created).toISOString(),
    updatedAt: Number.isNaN(updated) ? new Date().toISOString() : new Date(updated).toISOString(),
  }
}

function useStoreValue(crawler: SiteCrawlerRemoteClient, pickDirectory: () => Promise<string | null>) {
  const [sites, setSites] = useState<Site[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [resources, setResources] = useState(seedResources)
  const [articles, setArticles] = useState(seedArticles)
  const [promptSettings, setPromptSettings] = useState(null)
  const [promptError, setPromptError] = useState('')
  const prompts = promptSettings?.prompts ?? []
  useEffect(() => {
    let cancelled = false
    void crawler.readRewritePrompts().then((result) => {
      if (cancelled) return
      if (result.ok) setPromptSettings(result.value)
      else setPromptError(result.error.message)
    })
    return () => { cancelled = true }
  }, [crawler])
  const savePromptSettings = async (prompts) => {
    const result = await crawler.saveRewritePrompts({ prompts })
    if (!result.ok) {
      toastMsg(`保存提示词失败：${result.error.message}`, 'error')
      return false
    }
    setPromptSettings(result.value)
    return true
  }
  const [proxies, setProxies] = useState(seedProxies)
  const [syncTargets, setSyncTargets] = useState<readonly SyncTargetSummary[]>([])
  const [fieldMappings, setFieldMappings] = useState<readonly FieldMappingRecord[]>([])
  const [syncRuns, setSyncRuns] = useState<readonly SyncRunRecord[]>([])
  const [taskRuns, setTaskRuns] = useState<readonly TaskRunRecord[]>([])
  const [syncTasks, setSyncTasks] = useState<readonly SyncTaskRecord[]>([])
  const [toast, setToastState] = useState<{ message: string; tone: 'success' | 'error' | 'warning' } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const toastTimer = useRef<number>(0)
  const toastMsg = (message: string, tone: 'success' | 'error' | 'warning' = 'success') => {
    setToastState({ message, tone })
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastState(null), 2200)
  }

  const selectedPage = useCrawlerPage()
  const requestId = useRef(0)
  const [taskStats, setTaskStats] = useState<NonNullable<import('../remote.ts').SiteCrawlerSnapshot['taskStats']>>({})
  const [managementVersion, setManagementVersion] = useState(0)
  const applyManagement = useCallback((data) => {
    setRules(data.rules.flatMap((rule) => {
      const revision = data.ruleRevisions.find(item => item.id === rule.activeRevisionId)
      if (!revision) return []
      const saved = revision.rule
      if (saved.list.itemSelector === '__detail_rule__') return [{
        revision: rule.revision, id: rule.id, siteId: rule.siteId, type: 'detail' as const, name: rule.name,
        sampleUrl: saved.detail.sampleUrl, contentType: saved.detail.contentType,
        fields: FIXED_DETAIL_FIELD_META.map(([key, label]) => {
          const field = saved.detail.fields[key]
          return { key, label, selector: field?.selector ?? key, multiple: field?.multiple ?? false }
        }),
        tested: revision.testedAt !== null, updatedAt: displayTime(rule.updatedAt), code: revision.pythonCode, extraction: saved.aiExtraction, manualPython: saved.pythonExtraction,
      }]
      return [{
        revision: rule.revision, id: rule.id, siteId: rule.siteId, type: 'list' as const, name: rule.name,
        source: { type: saved.mode === 'browser' ? 'click' as const : saved.list.pagination ?? (saved.aiExtraction?.kind === 'list' ? 'address' as const : 'api' as const), url: saved.list.urlTemplate, firstPageUrl: saved.list.firstPageUrl, titleRule: saved.list.title?.selector ?? '', detailUrlRule: saved.list.link.selector, nextPageSelector: saved.list.nextPageSelector },
        tested: revision.testedAt !== null, updatedAt: displayTime(rule.updatedAt), code: revision.pythonCode, extraction: saved.aiExtraction, manualPython: saved.pythonExtraction,
      }]
    }))
    setTasks(data.tasks.map(task => ({
      id: task.id, revision: task.revision, name: task.name, siteId: task.siteId, startPage: task.startPage, endPage: task.endPage,
      storageRoot: task.storageRoot, maxSizeMb: task.maxSizeMb ?? null, matchYyb: !!task.matchYyb, skipped: task.skipped,
      watermark: task.watermark ?? data.sites?.some(site => site.id === task.siteId && !!site.watermarkDataUrl), listRuleId: task.listRuleId, detailRuleId: task.detailRuleId,
      status: task.status === 'queued' ? 'pending' : task.status === 'completed' ? 'done' : task.status === 'interrupted' ? 'failed' : task.status,
      collected: task.collected, total: task.total, retries: 0, createdAt: displayTime(task.createdAt),
    })))
    setTaskStats(data.taskStats ?? {})
  }, [])
  const refresh = async (): Promise<void> => {
    const id = ++requestId.current
    const result = await crawler.pageSnapshot(selectedPage)
    if (id !== requestId.current) return
    if (!result.ok) {
      setLoadError(result.error.message)
      setLoading(false)
      return
    }
    setSites(result.value.sites.map(siteFromRecord))
    if (selectedPage === 'rules' || selectedPage === 'tasks') setManagementVersion(v => v + 1)
    else applyManagement(result.value)
    setArticles(result.value.articles.map(articleFromRecord))
    setResources(result.value.resources.map(resourceFromRecord))
    setSyncTargets(result.value.syncTargets)
    setFieldMappings(result.value.fieldMappings)
    setSyncRuns(result.value.syncRuns)
    setTaskRuns(result.value.taskRuns)
    setSyncTasks(result.value.syncTasks)
    setLoadError(null)
    setLoading(false)
  }

  useEffect(() => { void refresh(); return () => { requestId.current++ } }, [crawler, selectedPage])
  useEffect(() => {
    if (!tasks.some(task => ['running', 'pausing', 'paused', 'cancelling'].includes(task.status)) && !syncTasks.some(task => task.status === 'running') && !Object.values(taskStats).some(stats => stats.imagesPending > 0)) return
    const timer = window.setInterval(() => { void refresh() }, 1500)
    return () => window.clearInterval(timer)
  }, [crawler, tasks, syncTasks, taskStats, selectedPage])

  const saveSite = async (site: Site): Promise<boolean> => {
    const timestamp = new Date().toISOString()
    const url = new URL(site.url)
    const record: SiteRecord = {
      id: SiteId(site.id || crypto.randomUUID()), revision: site.id ? site.revision + 1 : 0,
      name: site.name.trim(), baseUrl: url.href, allowedHosts: [url.hostname], notes: site.note,
      enabled: site.enabled, ...(site.watermark ? { watermarkDataUrl: site.watermark } : {}),
      ...(site.watermarkName ? { watermarkName: site.watermarkName } : {}), watermarkPosition: site.wmPos,
      createdAt: site.id ? new Date(site.createdAt.replace(' ', 'T') + ':00+08:00').toISOString() : timestamp, updatedAt: timestamp,
    }
    const result = await crawler.saveSite(record, site.id ? site.revision : null)
    if (!result.ok) { toastMsg(`保存失败：${result.error.message}`, 'error'); return false }
    setSites((current) => {
      const saved = siteFromRecord(result.value)
      return current.some(item => item.id === saved.id) ? current.map(item => item.id === saved.id ? saved : item) : [saved, ...current]
    })
    return true
  }

  const deleteSite = async (site: Site): Promise<boolean> => {
    const result = await crawler.deleteSite(SiteId(site.id), site.revision)
    if (!result.ok) { toastMsg(`删除失败：${result.error.message}`, 'error'); return false }
    setSites(current => current.filter(item => item.id !== site.id))
    return true
  }

  const saveRule = async (draft: Rule): Promise<boolean> => {
    const timestamp = new Date().toISOString()
    const revisionId = RuleRevisionId(crypto.randomUUID())
    const site = sites.find(item => item.id === draft.siteId)
    if (!site) { toastMsg('保存失败：采集站点不存在', 'error'); return false }
    const rule = draft.type === 'list' ? {
      version: SITE_CRAWLER_CONTRACT_VERSION, mode: draft.source.type === 'click' ? 'browser' as const : 'http' as const,
      list: { urlTemplate: draft.source.url, ...(draft.source.type !== 'click' ? { pagination: draft.source.type } : {}), firstPageUrl: draft.source.firstPageUrl?.trim() || undefined, ...(draft.source.type === 'click' && draft.source.nextPageSelector ? { nextPageSelector: draft.source.nextPageSelector } : {}), itemSelector: '__list_rule__', link: { selector: draft.source.detailUrlRule || 'url', required: true as const }, ...(draft.source.titleRule ? { title: { selector: draft.source.titleRule } } : {}) },
      detail: { sampleUrl: site.url, fields: { title: { selector: 'title', required: true } }, resources: [] },
    } : {
      version: SITE_CRAWLER_CONTRACT_VERSION, mode: 'http' as const,
      list: { urlTemplate: `${site.url}${site.url.includes('?') ? '&' : '?'}page={page}`, itemSelector: '__detail_rule__', link: { selector: 'a', required: true as const } },
      detail: { sampleUrl: draft.sampleUrl, contentType: draft.contentType, fields: Object.fromEntries(draft.fields.map(field => [field.key, { selector: field.selector || field.key, multiple: field.multiple, required: field.key === 'title' }])), resources: [] },
    }
    const revision: RuleRevisionRecord = { id: revisionId, ruleId: RuleId(draft.id), number: 1, rule: draft.manualPython ? { ...rule, pythonExtraction: true } : draft.extraction ? { ...rule, aiExtraction: draft.extraction } : rule, ...(draft.code ? { pythonCode: draft.code } : {}), testedAt: draft.tested ? timestamp : null, createdAt: timestamp }
    const base: RuleRecord = { id: RuleId(draft.id), siteId: SiteId(draft.siteId), revision: 0, name: draft.name, activeRevisionId: revisionId, createdAt: timestamp, updatedAt: timestamp }
    const saved = await crawler.saveRuleConfiguration(base, revision)
    if (!saved.ok) { toastMsg(`保存失败：${saved.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const deleteRule = async (rule: Rule): Promise<boolean> => {
    const result = await crawler.deleteRule(RuleId(rule.id), rule.revision)
    if (!result.ok) { toastMsg(`删除失败：${result.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const saveTask = async (task: Task): Promise<boolean> => {
    const timestamp = new Date().toISOString()
    const existing = tasks.find(item => item.id === task.id)
    const record: TaskRecord = {
      id: TaskId(task.id), siteId: SiteId(task.siteId), listRuleId: RuleId(task.listRuleId), detailRuleId: RuleId(task.detailRuleId),
      revision: existing ? existing.revision + 1 : 0, name: task.name, startPage: task.startPage, endPage: task.endPage,
      storageRoot: task.storageRoot, watermark: task.watermark, maxSizeMb: task.maxSizeMb, matchYyb: task.matchYyb,
      status: existing ? (existing.status === 'pending' ? 'queued' : existing.status === 'done' ? 'completed' : existing.status) : 'queued',
      collected: existing?.collected ?? 0, total: existing?.total ?? 0, skipped: existing?.skipped ?? 0,
      createdAt: existing ? new Date(existing.createdAt.replace(' ', 'T') + ':00+08:00').toISOString() : timestamp, updatedAt: timestamp,
    }
    const result = await crawler.saveTask(record, existing?.revision ?? null)
    if (!result.ok) { toastMsg(`保存失败：${result.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const deleteTask = async (task: Task): Promise<boolean> => {
    const result = await crawler.deleteTask(TaskId(task.id))
    if (!result.ok) { toastMsg(`删除失败：${result.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const startTask = async (task: Task): Promise<boolean> => {
    const result = await crawler.startTask(TaskId(task.id), task.revision)
    if (!result.ok) { toastMsg(`启动失败：${result.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const pauseTask = async (task: Task): Promise<boolean> => {
    const result = await crawler.pauseTask(TaskId(task.id), task.revision)
    if (!result.ok) { toastMsg(`暂停失败：${result.error.message}`, 'error'); return false }
    await refresh(); return true
  }

  const loadArticlesPage = async (page: number, pageSize: number, siteId: string, keyword: string, contentStatus: TaskArticleQuery['contentStatus'], rewriteStatus = 'all') => {
    const result = await crawler.listArticlesPage(page, pageSize, siteId ? SiteId(siteId) : null, keyword, contentStatus, rewriteStatus)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    return { ok: true as const, items: result.value.items.map(articleFromRecord), resources: (result.value.resources ?? []).map(resourceFromRecord), total: result.value.total }
  }

  const deleteArticles = async (ids: readonly string[]): Promise<boolean> => {
    const result = await crawler.deleteArticlesWithImages(ids.map(ArticleId))
    if (!result.ok) { toastMsg(`删除失败：${result.error.message}`, 'error'); return false }
    setArticles(current => current.filter(article => !ids.includes(article.id)))
    toastMsg(`已删除 ${result.value.deletedArticles} 条采集数据${result.value.failedImages ? `，${result.value.failedImages} 张图片删除失败` : ''}`, result.value.failedImages ? 'warning' : 'success')
    return true
  }

  const loadTaskArticlesPage = useCallback(async (taskId: string, page: number, pageSize: number, query: TaskArticleQuery) => {
    const result = await crawler.listTaskArticlesPage(TaskId(taskId), page, pageSize, query)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    return { ok: true as const, items: result.value.items.map(articleFromRecord), resources: (result.value.resources ?? []).map(resourceFromRecord), total: result.value.total }
  }, [crawler])

  const loadRunArticles = async (runId: string) => {
    const result = await crawler.listRunArticles(TaskRunId(runId))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    return { ok: true as const, items: result.value.map(articleFromRecord) }
  }

  const clearCollectedData = async () => {
    const result = await crawler.clearCollectedData()
    await refresh()
    return result
  }

  const clearTaskArticles = async (taskId: string, deleteFiles: boolean): Promise<boolean> => {
    const result = await crawler.clearTaskArticles(TaskId(taskId), deleteFiles)
    if (!result.ok) { toastMsg(`清空失败：${result.error.message}`, 'error'); return false }
    await refresh()
    const fileResult = deleteFiles
      ? `，删除 ${result.value.deletedResources} 个本地资源${result.value.failedImages ? `，${result.value.failedImages} 个文件删除失败` : ''}`
      : '，本地文件已保留'
    toastMsg(`已清空 ${result.value.deletedArticles} 条采集数据${fileResult}`, result.value.failedImages ? 'warning' : 'success')
    return true
  }

  const rewriteArticle = async (id: string, promptId: string, contentType: 'software' | 'game') => {
    const result = await crawler.rewriteArticle(ArticleId(id), promptId, contentType)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    const article = articleFromRecord(result.value)
    setArticles(current => current.map(item => item.id === id
      ? { ...item, status: article.status, rewritten: article.rewritten, promptVersion: article.promptVersion }
      : item))
    return { ok: true as const, article }
  }

  const openResourceDirectory = async (id: string) => {
    const result = await crawler.openResourceDirectory(ResourceId(id))
    if (!result.ok) toastMsg(`打开目录失败：${result.error.message}`, 'error')
  }

  const deleteResource = async (id: string) => {
    const result = await crawler.deleteResource(ResourceId(id))
    if (!result.ok) throw new Error(result.error.message)
    setResources(current => current.filter(item => item.id !== id))
  }

  const loadResourcesPage = async (page: number, pageSize: number, siteId: string, kind: Resource['kind'] | 'all', keyword: string) => {
    const result = await crawler.listResourcesPage(page, pageSize, siteId ? SiteId(siteId) : null, kind === 'all' ? null : kind, keyword)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    return { ok: true as const, items: result.value.items.map(resourceFromRecord), total: result.value.total }
  }

  const buildAiRule = async (request: AiRuleRequest) => {
    try {
      const result = await crawler.buildAiRule(request)
      if (!result.ok) return { ok: false as const, message: result.error.message }
      return { ok: true as const, value: result.value }
    } catch (error) {
      return { ok: false as const, message: error instanceof Error ? error.message : String(error) }
    }
  }

  const runPythonRule = async (code: string, ruleType: 'list' | 'detail', argument: string, sampleRule?: PythonRuleRunRequest['sampleRule']) => {
    try {
      const result = await crawler.runPythonRule({ code, ruleType, argument, timeoutMs: 30_000, ...(sampleRule ? { sampleRule } : {}) })
      if (!result.ok) return { ok: false as const, message: result.error.message }
      return { ok: true as const, value: result.value }
    } catch (error) {
      return { ok: false as const, message: error instanceof Error ? error.message : String(error) }
    }
  }

  const saveSyncTarget = async (target: SyncTargetRecord) => {
    const result = await crawler.saveSyncTarget(target)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const, value: result.value }
  }
  const deleteSyncTarget = async (id: string) => {
    const result = await crawler.deleteSyncTarget(SyncTargetId(id))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const }
  }
  const testSyncTarget = async (target: SyncTargetRecord) => {
    const result = await crawler.testSyncTarget(target)
    return result.ok ? { ok: true as const, value: result.value } : { ok: false as const, message: result.error.message }
  }
  const loadMysqlColumns = async (targetId: string, table: string) => {
    const result = await crawler.listMysqlColumns(SyncTargetId(targetId), table)
    return result.ok ? { ok: true as const, value: result.value } : { ok: false as const, message: result.error.message }
  }
  const saveFieldMapping = async (mapping: FieldMappingRecord) => {
    const result = await crawler.saveFieldMapping(mapping)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const }
  }
  const deleteFieldMapping = async (id: string) => {
    const result = await crawler.deleteFieldMapping(FieldMappingId(id))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const }
  }
  const synchronize = async (targetId: string) => {
    const result = await crawler.syncArticles(SyncTargetId(targetId))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const, value: result.value }
  }
  const loadMysqlCategories = async (targetId: string) => {
    const result = await crawler.listMysqlCategories(SyncTargetId(targetId))
    return result.ok ? { ok: true as const, value: result.value } : { ok: false as const, message: result.error.message }
  }
  const saveSyncTask = async (task: SyncTaskRecord) => {
    const result = await crawler.saveSyncTask(task)
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const, value: result.value }
  }
  const deleteSyncTask = async (id: string) => {
    const result = await crawler.deleteSyncTask(SyncTaskId(id))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const }
  }
  const startSyncTask = async (id: string) => {
    const result = await crawler.startSyncTask(SyncTaskId(id))
    if (!result.ok) return { ok: false as const, message: result.error.message }
    await refresh(); return { ok: true as const }
  }
  const queryLocalData = (sql: string) => crawler.queryLocalData(sql)

  const loadArticleSyncStatus = (articleId: string) => crawler.getArticleSyncStatus(ArticleId(articleId))

  const loadSyncLogsPage = async (taskId: string, page: number, pageSize: number) => {
    const result = await crawler.listSyncLogsPage(SyncTaskId(taskId), page, pageSize)
    return result.ok ? { ok: true as const, value: result.value } : { ok: false as const, message: result.error.message }
  }

  const sitesRef = useRef(sites)
  sitesRef.current = sites
  const tasksRef = useRef(tasks)
  tasksRef.current = tasks

  const emitOutputs = (t: Task) => {
    const site = slug(sitesRef.current.find(s => s.id === t.siteId)?.name ?? 'site')
    const picks = [APPS[Math.floor(Math.random() * APPS.length)], APPS[Math.floor(Math.random() * APPS.length)]]
    const time = now()
    setResources(rs => [
      ...picks.flatMap((a, i) => [
        { id: uid('r'), siteId: t.siteId, taskId: t.id, kind: 'image' as const, name: 'screenshot_01.webp', size: '254 KB', path: `/data/crawler/${site}/${slug(a.t)}/screenshot_01.webp`, url: IMG[(i + 2) % 4], watermarked: t.watermark, time },
        { id: uid('r'), siteId: t.siteId, taskId: t.id, kind: 'apk' as const, name: `${slug(a.t)}_${a.v}.apk`, size: '86.2 MB', path: `/data/crawler/${site}/${slug(a.t)}/${slug(a.t)}_${a.v}.apk`, watermarked: false, time },
      ]),
      ...rs,
    ])
    setArticles(as => [
      ...picks.map(a => ({ id: uid('a'), siteId: t.siteId, title: a.t, version: a.v, sourceUrl: `${t.entryUrl}/${slug(a.t)}`, original: a.d, status: 'raw' as const, time })),
      ...as,
    ])
  }

  return {
    sites, setSites, rules, setRules, tasks, setTasks, taskStats, resources, setResources, articles, setArticles,
    prompts, promptSettings, promptError, savePromptSettings, proxies, setProxies, toast, toastMsg, loading, loadError, refresh, clearCollectedData,
    crawler, managementVersion, applyManagement, saveSite, deleteSite, saveRule, deleteRule, saveTask, deleteTask, startTask, pauseTask, buildAiRule, runPythonRule, loadArticlesPage, loadTaskArticlesPage, loadRunArticles, clearTaskArticles, rewriteArticle, deleteArticles, deleteResource, openResourceDirectory, loadResourcesPage, readResourceImage: (id: string) => crawler.readResourceImage(ResourceId(id)), pickDirectory,
    syncTargets, fieldMappings, syncRuns, taskRuns, syncTasks, saveSyncTarget, deleteSyncTarget, testSyncTarget, loadMysqlColumns, saveFieldMapping, deleteFieldMapping, synchronize,
    retryTaskImages: async (id: string) => {
      const result = await crawler.retryTaskImages(TaskId(id))
      if (!result.ok) toastMsg(result.error.message, 'error')
      await refresh()
    },
    getSystemSettings: () => crawler.getSystemSettings(), saveSystemSettings: (settings: CrawlerSystemSettings) => crawler.saveSystemSettings(settings),
    queryLocalData, loadMysqlCategories, saveSyncTask, deleteSyncTask, startSyncTask, loadArticleSyncStatus, loadSyncLogsPage,
    siteName: (id: string) => sites.find(s => s.id === id)?.name ?? '—',
  }
}

type Store = ReturnType<typeof useStoreValue>
const Ctx = createContext<Store | null>(null)
export function StoreProvider({ crawler, pickDirectory, children }: { crawler: SiteCrawlerRemoteClient; pickDirectory: () => Promise<string | null>; children: ReactNode }) {
  const v = useStoreValue(crawler, pickDirectory)
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>
}
export const useStore = () => useContext(Ctx)!

// ---------- Python code generation ----------
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export type ListDraft = Pick<ListRule, 'source'>
export type DetailDraft = Pick<DetailRule, 'sampleUrl' | 'fields'>

export function genListPy(r: ListDraft, siteName: string, siteBaseUrl = '') {
  if (r.source.type === 'api') {
    return `# -*- coding: utf-8 -*-
# 列表采集规则 · ${siteName} · 接口
import json
import sys
from urllib.parse import urljoin
from urllib.request import Request, urlopen

SOURCE_URL = "${q(r.source.url)}"
SITE_BASE_URL = "${q(siteBaseUrl)}"
TITLE_RULE = "${q(r.source.titleRule)}"
DETAIL_URL_RULE = "${q(r.source.detailUrlRule)}"


def crawl_list(page: int) -> list[dict]:
    url = SOURCE_URL.replace("{page}", str(page))
    request = Request(url, headers={"User-Agent": "Mozilla/5.0 HarnessCrawler/1.0"})
    with urlopen(request, timeout=15) as response:
        payload = json.load(response)
    rows = payload if isinstance(payload, list) else next((v for v in payload.values() if isinstance(v, list)), [])
    return [{"title": str(row.get(TITLE_RULE, "")), "url": urljoin(SITE_BASE_URL or url, str(row.get(DETAIL_URL_RULE, "")))} for row in rows]


if __name__ == "__main__":
    page = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    print(json.dumps(crawl_list(page), ensure_ascii=False, indent=2))
`
  }
  return `# -*- coding: utf-8 -*-
# 列表采集规则 · ${siteName} · 点击分页
import json
import sys
from urllib.parse import urljoin

import requests
from parsel import Selector

SOURCE_URL = "${q(r.source.url)}"
SITE_BASE_URL = "${q(siteBaseUrl)}"


def crawl_list(page: int = 1) -> list[dict]:
    url = SOURCE_URL.replace("{page}", str(page))
    resp = requests.get(url, timeout=15)
    resp.raise_for_status()
    sel = Selector(resp.text)
    titles = sel.css("${q(r.source.titleRule)}").getall()
    links = sel.css("${q(r.source.detailUrlRule)}").getall()
    return [{"title": title.strip(), "url": urljoin(SITE_BASE_URL or url, href)} for title, href in zip(titles, links)]


if __name__ == "__main__":
    page = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    print(json.dumps(crawl_list(page), ensure_ascii=False, indent=2))
`
}

export function genDetailPy(r: DetailDraft, siteName: string) {
  return `# -*- coding: utf-8 -*-
# 详情页采集规则 · ${siteName}
import html as html_module
import json
import re
import sys
from urllib.parse import urljoin
from urllib.request import Request, urlopen

SAMPLE_URL = "${q(r.sampleUrl)}"
HEADERS = {"User-Agent": "Mozilla/5.0 HarnessCrawler/1.0"}


def clean(fragment: str) -> str:
    text = re.sub(r"<[^>]+>", "", fragment)
    return re.sub(r"\\s+", " ", html_module.unescape(text)).strip()


def first(source: str, pattern: str) -> str:
    match = re.search(pattern, source, re.I | re.S)
    return clean(match.group(1)) if match else ""


def fragment(source: str, pattern: str) -> str:
    match = re.search(pattern, source, re.I | re.S)
    return match.group(1).strip() if match else ""


def info(source: str, label: str) -> str:
    pattern = r"<li[^>]*>\\s*<em>\\s*" + re.escape(label) + r"[：:]?\\s*</em>(.*?)</li>"
    return first(source, pattern)


def crawl_detail(url: str) -> dict:
    request = Request(url, headers=HEADERS)
    with urlopen(request, timeout=20) as response:
        source = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
        final_url = response.geturl()
    seo_title = first(source, r"<title[^>]*>(.*?)</title>")
    seo_title = re.sub(r"\\s*-\\s*3322软件站\\s*$", "", seo_title)
    keyword_match = re.search(r"<meta[^>]+name=[\\\"']keywords[\\\"'][^>]+content=[\\\"']([^\\\"']*)", source, re.I)
    thumb = first(source, r"class=[\\\"'][^\\\"']*mobdet_pic[^\\\"']*[\\\"'][^>]*>.*?<img[^>]+src=[\\\"']([^\\\"']+)")
    photos = []
    gallery = re.search(r"id=[\\\"']snapShotWrap[\\\"'](.*?)(?:</div>\\s*</div>\\s*</div>)", source, re.I | re.S)
    if gallery:
        for image in re.findall(r"<img[^>]+(?:src|data-src)=[\\\"']([^\\\"']+)", gallery.group(1), re.I):
            absolute = urljoin(final_url, image)
            if absolute not in photos:
                photos.append(absolute)
    raw_size = info(source, "大小")
    size_match = re.match(r"^([\\d.]+)\\s*([a-z]+)$", raw_size, re.I)
    return {
        "title": seo_title,
        "seokeyword": clean(keyword_match.group(1)) if keyword_match else "",
        "apptitle": first(source, r"class=[\\\"'][^\\\"']*mob_del_name[^\\\"']*[\\\"'][^>]*>.*?<h1[^>]*>(.*?)</h1>"),
        "thumb": urljoin(final_url, thumb) if thumb else "",
        "keywords": "",
        "apkname": "",
        "apkpgname": info(source, "包名"),
        "md5value": info(source, "MD5"),
        "product": info(source, "厂商"),
        "version": info(source, "版本"),
        "filesize": size_match.group(1) if size_match else raw_size,
        "byteType": size_match.group(2).upper() if size_match else "",
        "bah": info(source, "备案号"),
        "catType": info(source, "类别"),
        "photos": ",".join(photos),
        "content": fragment(source, r'''id=["']xqjs["'].*?class=["'][^"']*des[^"']*["'][^>]*>(.*?)(?=<div[^>]+class=["'][^"']*comm_itembox)'''),
    }


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else SAMPLE_URL
    print(json.dumps(crawl_detail(target), ensure_ascii=False, indent=2))
`
}

export const SAMPLE_VALUES: Record<string, string | string[]> = {
  title: 'PUBG MOBILE',
  version: '3.4.0',
  size: '1.21 GB',
  icon: 'https://image.winudf.com/v2/image1/icon.png',
  screenshots: ['…/screen_01.webp', '…/screen_02.webp', '…/screen_03.webp'],
  description: '<p>PUBG MOBILE is the original battle royale game…</p>',
  download_url: 'https://d.apkpure.com/b/XAPK/com.tencent.ig?version=latest',
}
export const SAMPLE_LIST = APPS.map((a, i) => ({ title: a.t, url: `/${slug(a.t)}/com.app.${i}`, thumb: `…/thumb_${i}.webp` }))
