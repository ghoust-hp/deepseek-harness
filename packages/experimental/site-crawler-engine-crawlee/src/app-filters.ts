/** Software-size and package matching for collection-task detail records. */
import { load } from 'cheerio'
import { z } from 'zod'

const sizeUnits: Readonly<Record<string, number>> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }

function unitBytes(unit: string) {
  const key = unit.trim().toUpperCase()
  if (key === 'B') return 1
  const match = /^([KMGT])(?:I?B)?$/.exec(key)
  return match ? sizeUnits[match[1]!] : undefined
}

/**
 * @param raw - reported software size, optionally including its unit.
 * @param unit - separate size unit from the extraction rule.
 * @param limitMb - inclusive limit in binary megabytes.
 * @returns whether the declared size is positive, unambiguous and within the limit.
 */
export function withinAppSize(raw: string | readonly string[] | undefined, unit: string | readonly string[] | undefined, limitMb: number): boolean {
  if (typeof raw !== 'string' || (unit !== undefined && typeof unit !== 'string')) return false
  const parts = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(raw.trim())
  if (!parts) return false
  const suffix = parts[2] || ''
  const separate = unit?.trim() || ''
  const bytes = unitBytes(suffix || separate)
  if (!bytes || (separate && unitBytes(separate) !== bytes)) return false
  const size = Number(parts[1]) * bytes
  return size > 0 && size <= limitMb * 1024 ** 2
}

const mainCard = z.object({
  pkg_name: z.string().optional(),
  report_info: z.object({ pkgname: z.string().optional() }).nullish(),
  version_name: z.string().nullish(),
  download_url: z.string().nullish(),
})
const detailResponse = z.object({
  props: z.object({ pageProps: z.object({ dynamicCardResponse: z.object({
    ret: z.literal(0).optional(),
    data: z.object({ components: z.array(z.unknown()) }),
  }) }) }),
})
const detailComponent = z.object({ data: z.object({ itemData: z.array(z.unknown()) }) })

/**
 * @param html - YingYongBao's mobile app detail page.
 * @param pkg - exact Android package name from the source site.
 * @returns the primary application's download URL or null for an unlisted or unavailable package.
 */
export function yybDownloadInfo(html: string, pkg: string) {
  const raw = load(html)('script#__NEXT_DATA__').first().text()
  if (!raw) throw new Error('应用宝页面缺少应用数据，请稍后重试')
  let payload: unknown
  try { payload = JSON.parse(raw) } catch (error) { throw new Error('应用宝页面数据无法解析', { cause: error }) }
  if (z.object({ page: z.literal('/404') }).safeParse(payload).success) return null
  const parsed = detailResponse.safeParse(payload)
  if (!parsed.success) throw new Error('应用宝详情数据异常，请检查页面或稍后重试')
  const components = parsed.data.props.pageProps.dynamicCardResponse.data.components
  const component = detailComponent.safeParse(components[1])
  if (!component.success) throw new Error('应用宝详情页缺少主应用卡片')
  const items = component.data.data.itemData
  if (!items.length) return null
  const primary = mainCard.safeParse(items[0])
  if (!primary.success) throw new Error('应用宝主应用信息格式异常')
  const item = primary.data
  const reported = item.report_info?.pkgname
  if ((reported ?? item.pkg_name) !== pkg || (item.pkg_name && item.pkg_name !== pkg)) return null
  const url = item.download_url && URL.parse(item.download_url)
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
  if (url.hostname === 'imtt2.dd.qq.com') url.hostname = 'imtt.dd.qq.com'
  return { url: url.href, version: item.version_name?.trim() }
}
