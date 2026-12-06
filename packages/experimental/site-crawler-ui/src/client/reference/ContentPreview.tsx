/** Read-only rich-text preview for content extracted from a site. */
import { useId, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Modal, SegmentedTabs, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { siteCrawlerResourceImageId, siteCrawlerResourceImagePath, siteCrawlerResourceImageUrl } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import DOMPurify from 'dompurify'
import css from './ContentPreview.module.css'

function imageUrl(value: string | null, pageUrl: string, allowLocalImages: boolean): string | undefined {
  const source = value?.trim()
  if (!source) return undefined
  if (source.startsWith(siteCrawlerResourceImagePath)) {
    const local = allowLocalImages && siteCrawlerResourceImageId(source)
    return local ? siteCrawlerResourceImageUrl(local) : undefined
  }
  if (/^data:image\/(?:avif|gif|jpeg|png|webp);base64,[\w+/=]+$/iu.test(source)) return source

  let url: URL
  try {
    url = new URL(source, pageUrl || undefined)
  } catch (error) {
    if (error instanceof TypeError) return undefined
    throw error
  }
  const host = url.hostname.replace(/\.$/u, '')
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password
    || url.origin === window.location.origin || !host.includes('.') || /^\d[\d.]*$/u.test(host)
    || host.startsWith('[') || /\.(?:localhost|local)$/u.test(host)) return undefined
  return url.href
}

function previewHtml(html: string, pageUrl: string, allowLocalImages: boolean): string {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['a', 'article', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li', 'ol', 'p', 'pre', 's', 'section', 'small', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tfoot', 'tr', 'u', 'ul'],
    ALLOWED_ATTR: ['alt', 'colspan', 'data-src', 'rowspan', 'src'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  })
  for (const image of fragment.querySelectorAll('img')) {
    const source = imageUrl(image.getAttribute('data-src'), pageUrl, allowLocalImages) ?? imageUrl(image.getAttribute('src'), pageUrl, allowLocalImages)
    if (source === undefined) {
      image.replaceWith(image.getAttribute('alt') ?? '')
      continue
    }
    image.removeAttribute('data-src')
    image.setAttribute('alt', image.getAttribute('alt') ?? '')
    image.setAttribute('loading', 'lazy')
    image.setAttribute('decoding', 'async')
    image.setAttribute('referrerpolicy', 'no-referrer')
    image.setAttribute('src', source)
  }
  const template = document.createElement('template')
  template.content.append(fragment)
  return template.innerHTML
}

/**
 * Open extracted HTML as formatted content or literal source text.
 * @param props.html - extracted body from the current rule result.
 * @param props.pageUrl - sample page address for relative images.
 * @param props.label - optional plain-text excerpt used as the trigger label.
 * @param props.allowLocalImages - enable saved crawler resource URLs in an article preview.
 * @param props.t - labels for the trigger and dialog.
 * @returns the preview trigger and its dialog.
 */
export function ContentPreview({ html, pageUrl, label, allowLocalImages = false, t }: PropsLocale<'siteCrawler'> & {
  readonly html: string; readonly pageUrl: string; readonly label?: string; readonly allowLocalImages?: boolean
}) {
  const [open, setOpen] = useState(false)
  const title = t('aiRuleContentPreview')
  const trigger = <button type="button" className={css.trigger} aria-haspopup="dialog" aria-label={label ? t('aiRuleViewContent') : undefined}
    onClick={() => setOpen(true)}>
    {label || t('aiRuleViewContent')}
  </button>

  return <>
    {label ? <Tooltip label={label} onlyWhenClipped portal side="top" delayMs={250}>{trigger}</Tooltip> : trigger}
    <Modal open={open} onClose={() => setOpen(false)} title={title} closeLabel={t('aiRuleClosePreview')} className={css.dialog!}>
      {open && <ContentViews html={html} pageUrl={pageUrl} allowLocalImages={allowLocalImages} title={title} t={t} />}
    </Modal>
  </>
}

/** Display sanitized rich text or the literal HTML of the same body.
 * @param props.html - Body as stored for display.
 * @param props.pageUrl - Base URL for relative images.
 * @param props.title - Accessible name for the view selector.
 * @param props.allowLocalImages - Allow authenticated crawler image URLs.
 * @param props.panelClassName - Scroll container style supplied by the enclosing view.
 * @param props.t - Localized view labels.
 * @returns Tabs and the selected content panel.
 */
export function ContentViews({ html, pageUrl, allowLocalImages = false, title, panelClassName, t }: PropsLocale<'siteCrawler'> & {
  readonly html: string; readonly pageUrl: string; readonly title: string
  readonly allowLocalImages?: boolean; readonly panelClassName?: string
}) {
  const [mode, setMode] = useState<'rich' | 'source'>('rich')
  const id = useId()
  return <>
    <SegmentedTabs size="sm" label={title} className={css.tabs} value={mode} onChange={setMode} items={[
      { value: 'rich', label: t('articleRichText'), id: `${id}-rich`, panelId: `${id}-rich-panel` },
      { value: 'source', label: t('articleHtmlSource'), id: `${id}-source`, panelId: `${id}-source-panel` },
    ]} />
    <div key={mode} id={`${id}-${mode}-panel`} role="tabpanel" aria-labelledby={`${id}-${mode}`} tabIndex={0} className={panelClassName ?? css.panel}>
      {mode === 'rich' ? <article className={css.article} dangerouslySetInnerHTML={{ __html: previewHtml(html, pageUrl, allowLocalImages) }} />
        : <pre className={css.source}><code>{html}</code></pre>}
    </div>
  </>
}
