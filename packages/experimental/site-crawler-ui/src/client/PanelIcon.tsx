import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bot, Database, DatabaseZap, Globe2, HardDriveDownload, LayoutDashboard, ListChecks,
  PlayCircle, Settings, type LucideIcon,
} from 'lucide-react'
import { selectCrawlerPage, useCrawlerPage, type CrawlerPageId } from './navigation.ts'
import css from './PanelIcon.module.css'

const ITEMS: readonly { readonly id: CrawlerPageId; readonly label: string; readonly icon: LucideIcon; readonly separated?: boolean }[] = [
  { id: 'overview', label: '采集概览', icon: LayoutDashboard },
  { id: 'sites', label: '站点配置', icon: Globe2 },
  { id: 'rules', label: '采集规则', icon: ListChecks },
  { id: 'tasks', label: '采集任务', icon: PlayCircle },
  { id: 'storage', label: '资源存储', icon: HardDriveDownload },
  { id: 'rewrite', label: 'AI 仿写', icon: Bot, separated: true },
  { id: 'sources', label: '数据源配置', icon: Database },
  { id: 'sync', label: '数据同步', icon: DatabaseZap },
  { id: 'query', label: '数据查询', icon: Database },
  { id: 'settings', label: '设置', icon: Settings },
]

/** Site-crawler glyph and its inline second-level navigation. */
export function PanelIcon({ size = 18, active = false }: { readonly size?: number; readonly active?: boolean }) {
  const icon = useRef<SVGSVGElement | null>(null)
  const [entry, setEntry] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(active)
  const page = useCrawlerPage()
  const menuId = useId()
  const bindIcon = useCallback((node: SVGSVGElement | null): void => {
    icon.current = node
    if (node === null) return
    const button = node.closest('button')
    const navigation = button?.closest('nav')
    let container = button?.parentElement
    while (container != null && container.parentElement !== navigation) container = container.parentElement
    setEntry(container ?? null)
  }, [])

  useEffect(() => {
    setOpen(active)
  }, [active])

  useEffect(() => {
    const button = icon.current?.closest('button')
    const navigation = button?.closest('nav')
    let container = button?.parentElement
    while (container != null && container.parentElement !== navigation) container = container.parentElement
    if (button === undefined || button === null || container === undefined || container === null) return
    const toggle = (event: MouseEvent): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
      setOpen(value => !value)
    }
    button.addEventListener('click', toggle, true)
    button.setAttribute('aria-expanded', String(open))
    button.setAttribute('aria-controls', menuId)
    button.classList.add(css.trigger!)
    container.classList.add(css.entry!)
    container.classList.toggle(css.entryOpen!, open)
    return () => {
      button.removeEventListener('click', toggle, true)
      button.removeAttribute('aria-expanded')
      button.removeAttribute('aria-controls')
      button.classList.remove(css.trigger!)
      container.classList.remove(css.entry!)
      container.classList.remove(css.entryOpen!)
    }
  }, [entry, menuId, open])

  return <>
    <svg ref={bindIcon} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3v10m0 0 4-4m-4 4L8 9M5 16v3h14v-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    {open && entry != null && createPortal(
      <div id={menuId} className={css.submenu!} aria-label="站点采集">
        {ITEMS.map((item) => {
          const Icon = item.icon
          return <button
            key={item.id}
            type="button"
            className={`${css.submenuButton!} ${page === item.id ? css.submenuButtonActive! : ''} ${item.separated ? css.submenuButtonSeparated! : ''}`}
            aria-current={page === item.id ? 'page' : undefined}
            onClick={() => { selectCrawlerPage(item.id) }}
          ><Icon className={css.submenuIcon!} aria-hidden="true" /><span>{item.label}</span></button>
        })}
      </div>,
      entry!,
    )}
  </>
}
