/** Single-line article fields with overflow previews and value-level clipboard actions. */
import { Tooltip, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Copy, ExternalLink, FolderOpen } from 'lucide-react'
import type { SiteCrawlerLocaleKey } from '../locales.ts'
import css from './ArticleText.module.css'
import { useStore } from './store.tsx'

const copyFields = new Map<string, SiteCrawlerLocaleKey>([
  ['apptitle', 'articleAppName'], ['apkname', 'rewriteSoftwareName'], ['apkpgname', 'articlePackageName'],
  ['md5value', 'rewriteMd5'], ['md5', 'rewriteMd5'], ['app名', 'articleAppName'], ['app名称', 'articleAppName'],
  ['软件名', 'rewriteSoftwareName'], ['软件名称', 'rewriteSoftwareName'], ['包名', 'articlePackageName'],
])

/** @param key - collected field name or display alias. @returns the label for a copyable field, if applicable. */
export function copyArticleField(key: string): SiteCrawlerLocaleKey | undefined {
  return copyFields.get(key.trim().toLowerCase())
}

/**
 * @param props.value - complete value to write to the clipboard.
 * @param props.field - localized field key used for the action and its result.
 * @param props.t - translator for copy feedback.
 * @returns a copy button that keeps the row's selection unchanged.
 */
export function ArticleCopy({ value, field, t }: PropsLocale<'siteCrawler'> & { value: string; field: SiteCrawlerLocaleKey }) {
  const { toastMsg } = useStore()
  const name = t(field)
  const label = t('articleCopyField', { field: name })
  return <Tooltip label={label} side="top" portal delayMs={250}>
    <button type="button" className={css.copy} aria-label={label} onClick={event => {
      event.stopPropagation()
      void writeClipboard(value).then(ok => toastMsg(t(ok ? 'articleCopied' : 'articleCopyFailed', { field: name }), ok ? 'success' : 'error'))
    }}><Copy size={14} aria-hidden="true" /></button>
  </Tooltip>
}

/**
 * @param props.value - full field value, with an empty value displayed as a dash.
 * @param props.href - original address when the field is a link.
 * @param props.showExternalIcon - display an external-link glyph beside a link.
 * @param props.copyField - localized label key when the field has a copy action.
 * @param props.className - optional page styling on the field row.
 * @param props.t - translator for clipboard feedback.
 * @returns a field that shows its full value when clipped and hovered.
 */
export function ArticleText({ value, href, showExternalIcon, copyField, className, t }: PropsLocale<'siteCrawler'> & {
  value: string; href?: string; showExternalIcon?: boolean; copyField?: SiteCrawlerLocaleKey | undefined; className?: string
}) {
  const text = value || '-'
  const anchor = href ? <a href={href} target="_blank" rel="noreferrer" className={css.link}>
    <span className={css.text}>{text}</span>{showExternalIcon && <ExternalLink size={12} aria-hidden="true" className={css.linkIcon} />}
  </a> : <span className={css.text}>{text}</span>

  return <span className={[css.line, className].filter(Boolean).join(' ')}>
    <Tooltip label={text} portal onlyWhenClipped side="top" delayMs={250}>{anchor}</Tooltip>
    {value && copyField && <ArticleCopy value={value} field={copyField} t={t} />}
  </span>
}

/** Display a saved APK path with clipboard and native directory actions. */
export function LocalApkPath({ resource, copyable = true, t }: PropsLocale<'siteCrawler'> & { resource: { id: string; path: string } | undefined; copyable?: boolean }) {
  const { openResourceDirectory } = useStore()
  const label = t('openApkDirectory')
  return <span className={css.line}>
    <ArticleText value={resource?.path ?? ''} copyField={copyable ? 'apkLocalPath' : undefined} t={t} />
    {resource && <Tooltip label={label} side="top" portal delayMs={250}>
      <button type="button" className={css.copy} aria-label={label} onClick={() => void openResourceDirectory(resource.id)}>
        <FolderOpen size={14} aria-hidden="true" />
      </button>
    </Tooltip>}
  </span>
}
