// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import './reference.css'
import './crawler-table.css'
import {
  ShieldCheck, CheckCircle2, CircleX, TriangleAlert,
} from 'lucide-react'
import { cx } from './ui.tsx'
import { StoreProvider, useStore } from './store.tsx'
import Overview from './pages/Overview.tsx'
import Sites from './pages/Sites.tsx'
import Rules from './pages/Rules.tsx'
import Tasks from './pages/Tasks.tsx'
import Storage from './pages/Storage.tsx'
import Rewrite from './pages/Rewrite.tsx'
import Sync from './pages/Sync.tsx'
import SyncTasks from './pages/SyncTasks.tsx'
import DataQuery from './pages/DataQuery.tsx'
import { FtpSettings } from './pages/FtpSettings.tsx'
import Settings from './pages/Settings.tsx'
import { selectCrawlerPage, useCrawlerPage, type CrawlerPageId } from '../navigation.ts'
import type { SiteCrawlerRemoteClient } from '../remote.ts'

type PageId = CrawlerPageId
const META: Record<PageId, { label: string; title: string; desc: string; tabs?: string[] }> = {
  query: { label: '数据查询', title: '数据查询', desc: '本地 SQLite 数据库' },
  overview: { label: '采集概览', title: '采集中心 · 概览', desc: '全流程运行状态' },
  sites: { label: '站点配置', title: '站点配置', desc: '维护采集站点基础信息与水印' },
  rules: { label: '采集规则', title: '采集规则', desc: '按站点分别配置列表页与详情页采集规则' },
  tasks: { label: '采集任务', title: '采集任务', desc: '按站点与页码范围创建并执行采集' },
  storage: { label: '资源存储', title: '资源存储', desc: '采集到本地的图片、APK 与元数据' },
  rewrite: { label: 'AI 仿写', title: 'AI 仿写', desc: '对采集到的详情内容进行仿写' },
  sources: { label: '数据源配置', title: '数据源配置', desc: '维护目标数据库连接与字段映射' },
  sync: { label: '数据同步', title: '数据同步', desc: '创建同步任务并查看执行结果' },
  settings: { label: '设置', title: '系统设置', desc: '管理提示词、代理 IP 和采集数据', tabs: ['仿写提示词', '代理 IP', '系统配置'] },
}
export default function App({ crawler, pickDirectory, t }: PropsLocale<'siteCrawler'> & { readonly crawler: SiteCrawlerRemoteClient; readonly pickDirectory: () => Promise<string | null> }) {
  return (
    <StoreProvider crawler={crawler} pickDirectory={pickDirectory}>
      <Shell crawler={crawler} t={t} />
    </StoreProvider>
  )
}

function Shell({ crawler, t }: PropsLocale<'siteCrawler'> & { crawler: SiteCrawlerRemoteClient }) {
  const store = useStore()
  const page = useCrawlerPage()
  const [tab, setTab] = useState(0)
  const cur = META[page]
  const tabs = page === 'settings' ? [...(cur.tabs ?? []), t('ftpTab')] : cur.tabs
  const go = (id: PageId, t = 0) => {
    selectCrawlerPage(id)
    setTab(t)
  }
  return (
    <div className="crawler-reference flex h-full min-h-0 overflow-hidden bg-white">
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className={cx('flex items-start justify-between border-b border-line px-7 pt-4', !tabs && 'pb-3.5')}>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-[15px] font-medium">{cur.title}</h1>
              <span className="flex items-center gap-1 text-[12.5px] text-mute"><ShieldCheck className="size-3.5" /> {cur.desc}</span>
            </div>
            {tabs && (
              <div className="mt-2 flex gap-7">
                {tabs.map((t, i) => (
                  <button key={t} onClick={() => setTab(i)} className={cx('relative pb-2.5 text-[14px]', i === tab ? 'text-brand' : 'text-[#555] hover:text-ink')}>
                    {t}
                    {i === tab && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>

        <div className="crawler-page-viewport scroll-thin flex-1 overflow-y-auto bg-[#fcfcfd]">
          <div className={`mx-auto max-w-[1280px] px-7 py-6 ${page === 'rules' || page === 'tasks' ? 'crawler-management' : ''} ${page === 'overview' ? '' : 'crawler-inner-ui'}`}>
            {page === 'overview' && <Overview go={go} crawler={crawler} />}
            {page === 'sites' && <Sites t={t} />}
            {page === 'rules' && <Rules tab={tab} setTab={setTab} t={t} />}
            {page === 'tasks' && <Tasks t={t} />}
            {page === 'storage' && <Storage t={t} />}
            {page === 'rewrite' && <Rewrite t={t} />}
            {page === 'sources' && <Sync t={t} />}
            {page === 'sync' && <SyncTasks t={t} crawler={crawler} />}
            {page === 'query' && <DataQuery t={t} />}
            {page === 'settings' && (tab === 3 ? <FtpSettings crawler={crawler} t={t} /> : <Settings tab={tab} t={t} />)}
          </div>
        </div>

      </main>

      {store.toast && (
        <div role={store.toast.tone === 'error' ? 'alert' : 'status'} className="fixed top-5 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-[13px] text-white shadow-lg">
          {store.toast.tone === 'error' ? <CircleX aria-hidden="true" className="size-4 shrink-0 text-[#ff8f86]" />
            : store.toast.tone === 'warning' ? <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-[#ffd184]" />
              : <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-[#7ee2a8]" />}
          {store.toast.message}
        </div>
      )}
    </div>
  )
}
