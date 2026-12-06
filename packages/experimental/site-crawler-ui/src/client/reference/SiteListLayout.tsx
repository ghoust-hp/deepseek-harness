/** Site navigation shared by the rule and task lists. */
import type { ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Globe, Layers } from 'lucide-react'
import type { Site } from './store.tsx'
import { Card } from './ui.tsx'
import styles from './SiteListLayout.module.css'

/** Display the site selector alongside the selected site's list. */
export function SiteListLayout({ sites, selected, onSelect, t, children }: PropsLocale<'siteCrawler'> & {
  sites: readonly Site[]
  selected: string
  onSelect: (id: string) => void
  children: ReactNode
}) {
  const options = [{ id: '', name: t('queryAllSites') }, ...sites]
  return <div className={styles.layout}>
    <Card className={styles.sidebar!}>
      <div className={styles.heading}>{t('querySite')}</div>
      <nav aria-label={t('querySite')} className={styles.options}>
        {options.map(({ id, name }) => {
          const Icon = id ? Globe : Layers
          return <button key={id} type="button" title={name} aria-pressed={id === selected} onClick={() => onSelect(id)}>
            <Icon size={15} aria-hidden="true" /><span>{name}</span>
          </button>
        })}
      </nav>
    </Card>
    <div className={styles.results}>{children}</div>
  </div>
}
