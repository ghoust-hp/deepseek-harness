import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Globe, HardDrive, ListChecks, Loader2, PenLine, Puzzle, RefreshCw } from 'lucide-react'
import type { CrawlerOverview } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { CrawlerPageId } from '../../navigation.ts'
import type { SiteCrawlerRemoteClient } from '../../remote.ts'
import { Button, Card, CardHead, Empty, Progress, Stat } from '../ui.tsx'

const flow = [
  { id: 'sites', icon: Globe, label: '站点配置' },
  { id: 'rules', icon: Puzzle, label: '采集规则' },
  { id: 'tasks', icon: ListChecks, label: '采集任务' },
  { id: 'storage', icon: HardDrive, label: '资源落盘' },
  { id: 'rewrite', icon: PenLine, label: 'AI 仿写' },
  { id: 'sync', icon: RefreshCw, label: '数据同步' },
] as const

export default function Overview({ go, crawler }: { go: (id: CrawlerPageId) => void; crawler: SiteCrawlerRemoteClient }) {
  const [data, setData] = useState<CrawlerOverview>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef(false)

  const refresh = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setLoading(true)
    try {
      const result = await crawler.getOverview(Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (result.ok) {
        setData(result.value)
        setError('')
      } else setError(result.error.message)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      pending.current = false
      setLoading(false)
    }
  }, [crawler])

  useEffect(() => { void refresh() }, [refresh])

  const today = data?.trend.at(-1)?.count
  const yesterday = data?.trend.at(-2)?.count
  const scale = Math.max(1, ...(data?.trend.map(day => day.count) ?? []))
  return <div className="space-y-5">
    <div className="flex justify-end"><Button variant="outline" disabled={loading} onClick={() => void refresh()}>{loading ? '读取中…' : '刷新'}</Button></div>
    {error && <p role="alert" className="text-[#c93a32]">概览读取失败 · {error}</p>}
    {data && <>
      <div className="crawler-overview-stats">
        <Stat label="今日新增" value={today?.toLocaleString() ?? '—'} sub={`昨日 ${(yesterday ?? 0).toLocaleString()} 条`} />
        <Stat label="运行中任务" value={data.running.length.toLocaleString()} />
        <Stat label="待仿写" value={data.pendingRewrite.toLocaleString()} />
        <Stat label="今日同步失败" value={data.todaySyncFailures.toLocaleString()} />
      </div>
    </>}
    <Card>
      <CardHead title="采集流水线" />
      <div className="flex items-stretch gap-2 overflow-x-auto p-5">
        {flow.map(({ id, icon: Icon, label }, index) => (
          <div key={id} className="flex min-w-[112px] flex-1 items-center gap-2">
            <button type="button" onClick={() => go(id)} className="flex-1 rounded-xl border border-line bg-white p-3.5 text-left transition-all hover:border-brand/40 hover:shadow-[0_2px_12px_rgba(77,107,254,0.08)]">
              <div className="flex size-8 items-center justify-center rounded-lg bg-[#eef1ff] text-brand"><Icon className="size-4" /></div>
              <div className="mt-3 whitespace-nowrap text-[13px] font-medium">{label}</div>
            </button>
            {index < flow.length - 1 && <ArrowRight className="size-4 shrink-0 text-[#c4c8ce]" />}
          </div>
        ))}
      </div>
    </Card>
    {data && <>
      <div className="crawler-overview-work">
        <Card>
          <CardHead title="运行中任务" right={<Button variant="ghost" onClick={() => go('tasks')}>采集任务 <ArrowRight className="size-3.5" /></Button>} />
          {data.running.length ? <div className="divide-y divide-line">
            {data.running.map(task => <div key={task.id} className="flex items-center gap-4 px-5 py-3.5">
              <Loader2 className="size-4 shrink-0 animate-spin text-brand" />
              <div className="min-w-0 flex-1">
                <button type="button" className="text-left text-[13px] font-medium" onClick={() => go(task.kind === 'crawl' ? 'tasks' : 'sync')}>{task.name}</button>
                {task.total > 0 && <Progress value={Math.min(100, 100 * task.processed / task.total)} />}
              </div>
              <span className="text-[12px] text-mute">{task.processed} / {task.total || '—'}</span>
            </div>)}
          </div> : <Empty text="暂无运行中的任务" />}
        </Card>
        <Card>
          <CardHead title="最近失败" />
          {data.failures.length ? <div className="divide-y divide-line">
            {data.failures.map(failure => <div key={failure.id} className="flex gap-3 px-5 py-3.5">
              <AlertTriangle className="size-4 shrink-0 text-[#c93a32]" />
              <div className="min-w-0">
                <button type="button" className="text-left text-[13px] font-medium" onClick={() => go(failure.kind === 'crawl' ? 'tasks' : 'sync')}>{failure.name}</button>
                <div className="text-[12px] text-mute">{failure.detail || (failure.kind === 'crawl' ? '采集失败' : '同步失败')}</div>
                <time className="text-[12px] text-mute" dateTime={failure.at}>{new Date(failure.at).toLocaleString()}</time>
              </div>
            </div>)}
          </div> : <Empty text="暂无失败记录" />}
        </Card>
      </div>
      <Card>
        <CardHead title="近 7 天采集趋势" />
        <div className="crawler-overview-trend">
          {data.trend.map(day => <div key={day.date} className="crawler-overview-day">
            <strong>{day.count.toLocaleString()}</strong>
            <div><span style={{ height: `${day.count / scale * 100}%` }} /></div>
            <time dateTime={day.date}>{day.date.slice(5)}</time>
          </div>)}
        </div>
      </Card>
    </>}
  </div>
}
