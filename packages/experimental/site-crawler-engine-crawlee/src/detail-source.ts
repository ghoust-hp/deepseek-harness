/** Fixed download-site detail extraction used by previews and generated-rule tests. */
import { load } from 'cheerio'
import type { DetailSourceFields } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

function clean(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

/** Extract the fixed detail record from one 32r-compatible HTML page. */
export function extractFixedDetailHtml(html: string, sourceUrl: string): DetailSourceFields {
  const $ = load(html)
  const info = (label: string): string => {
    const item = $('.p_sfSum li').filter((_, element) => clean($(element).find('em').first().text()).replace(/[：:]$/, '') === label).first()
    if (!item.length) return ''
    const copy = item.clone()
    copy.find('em').first().remove()
    return clean(copy.text())
  }
  const seoTitle = clean($('title').first().text()).replace(/\s*-\s*3322软件站\s*$/, '')
  const rawSize = info('大小')
  const size = rawSize.match(/^([\d.]+)\s*([a-z]+)$/i)
  const thumb = $('.mobdet_pic img').first().attr('src') ?? ''
  const photos = [...new Set($('#snapShotWrap .snopshot img').map((_, element) => {
    const source = $(element).attr('src') ?? $(element).attr('data-src') ?? ''
    return source ? new URL(source, sourceUrl).href : ''
  }).get().filter(Boolean))]
  const content = $('#xqjs .des').first().clone()
  content.find('.xbrecBox').remove()
  content.find('img').each((_, element) => {
    const image = $(element)
    const source = image.attr('src') ?? image.attr('data-src') ?? ''
    if (source) image.attr('src', new URL(source, sourceUrl).href)
    image.removeAttr('data-src')
  })
  return {
    title: seoTitle,
    seokeyword: clean($('meta[name="keywords"]').attr('content')),
    apptitle: clean($('.mob_del_name h1').first().text()),
    thumb: thumb ? new URL(thumb, sourceUrl).href : '',
    keywords: '',
    contenturl: sourceUrl,
    apkname: '',
    apkpgname: info('包名'),
    md5value: info('MD5'),
    product: info('厂商'),
    version: info('版本'),
    filesize: size?.[1] ?? rawSize,
    byteType: size?.[2]?.toUpperCase() ?? '',
    bah: info('备案号'),
    catType: info('类别'),
    photos: photos.join(','),
    content: content.html()?.trim() ?? '',
  }
}
