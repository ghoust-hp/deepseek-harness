// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { Globe, Puzzle, ListChecks, HardDrive, PenLine, RefreshCw, ArrowRight, CheckCircle2, Loader2, AlertTriangle } from 'lucide-react'
import { Card, CardHead, Stat, Badge, Progress, Button } from '../ui.tsx'

const flow = [
  { id: 'sites', icon: Globe, t: '站点配置', d: '12 个站点', s: '10 启用' },
  { id: 'rules', icon: Puzzle, t: '采集规则', d: '列表 + 详情', s: 'Python 已测试' },
  { id: 'tasks', icon: ListChecks, t: '采集任务', d: '3 运行中', s: '12,480 条/今日' },
  { id: 'storage', icon: HardDrive, t: '资源落盘', d: '186.4 GB', s: 'APK 2,341 · 图片 48k' },
  { id: 'rewrite', icon: PenLine, t: 'AI 仿写', d: '1,206 篇', s: '46 待审核' },
  { id: 'sync', icon: RefreshCw, t: '数据同步', d: '3 个目标库', s: '318 待同步' },
] as const

export default function Overview({ go }: { go: (id: any) => void }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <Stat label="今日采集条目" value="12,480" sub="较昨日 +18.2%" subTone="up" />
        <Stat label="资源下载 (APK / 图片)" value="214 / 9,820" sub="失败率 0.8%" />
        <Stat label="AI 仿写完成" value="1,206" sub="原创度均值 87%" subTone="up" />
        <Stat label="同步成功率" value="99.2%" sub="3 条失败待重试" subTone="down" />
      </div>

      <Card>
        <CardHead title="采集流水线" desc="站点 → 规则 → 任务 → 落盘 → 仿写 → 同步，点击任一节点进入对应模块" />
        <div className="flex items-stretch gap-2 p-5">
          {flow.map((f, i) => {
            const Icon = f.icon
            return (
              <div key={f.id} className="flex flex-1 items-center gap-2">
                <button
                  onClick={() => go(f.id)}
                  className="group flex-1 rounded-xl border border-line bg-white p-3.5 text-left transition-all hover:border-brand/40 hover:shadow-[0_2px_12px_rgba(77,107,254,0.08)]"
                >
                  <div className="flex size-8 items-center justify-center rounded-lg bg-[#eef1ff] text-brand">
                    <Icon className="size-4" />
                  </div>
                  <div className="mt-3 text-[13px] font-medium">{f.t}</div>
                  <div className="mt-0.5 text-[15px] font-semibold tabular-nums">{f.d}</div>
                  <div className="mt-0.5 text-[11.5px] text-mute">{f.s}</div>
                </button>
                {i < flow.length - 1 && <ArrowRight className="size-4 shrink-0 text-[#c4c8ce]" />}
              </div>
            )
          })}
        </div>
      </Card>

      <div className="grid grid-cols-[1.4fr_1fr] gap-5">
        <Card>
          <CardHead title="运行中任务" right={<Button variant="ghost" onClick={() => go('tasks')}>全部任务 <ArrowRight className="size-3.5" /></Button>} />
          <div className="divide-y divide-line">
            {[
              { n: 'apkpure · 游戏分类全量', s: 'apkpure.com', p: 68, c: '6,812 / 10,000', sp: '42 条/分' },
              { n: '豌豆荚 · 每日增量', s: 'wandoujia.com', p: 34, c: '1,207 / 3,550', sp: '28 条/分' },
              { n: 'uptodown · 工具类 APK', s: 'uptodown.com', p: 91, c: '2,730 / 3,000', sp: '35 条/分' },
            ].map((t) => (
              <div key={t.n} className="flex items-center gap-4 px-5 py-3.5">
                <Loader2 className="size-4 animate-spin text-brand" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-medium">
                    {t.n} <span className="text-[12px] font-normal text-mute">{t.s}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <Progress value={t.p} />
                    <span className="w-10 text-right text-[12px] text-mute tabular-nums">{t.p}%</span>
                  </div>
                </div>
                <div className="w-28 text-right">
                  <div className="text-[12.5px] tabular-nums">{t.c}</div>
                  <div className="text-[11.5px] text-mute">{t.sp}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="智能体轨迹" desc="最近的工具调用" />
          <div className="space-y-3.5 px-5 py-4">
            {[
              { i: CheckCircle2, c: 'text-[#22a35a]', t: 'rule.generate', d: '为 APKPure 生成详情页采集规则并通过 Python 测试', time: '1 分钟前' },
              { i: CheckCircle2, c: 'text-[#22a35a]', t: 'rewrite.batch', d: '仿写 120 篇，平均原创度 88%', time: '6 分钟前' },
              { i: AlertTriangle, c: 'text-[#e89a1c]', t: 'fetch.retry', d: 'wandoujia 触发 429，自动降速至 1 req/s', time: '11 分钟前' },
              { i: CheckCircle2, c: 'text-[#22a35a]', t: 'sync.push', d: '推送 300 条至 MySQL · cms_prod', time: '18 分钟前' },
              { i: CheckCircle2, c: 'text-[#22a35a]', t: 'storage.save', d: '下载 APK 48 个 · 3.2 GB', time: '22 分钟前' },
            ].map((e, k) => (
              <div key={k} className="flex gap-3">
                <e.i className={`mt-0.5 size-4 shrink-0 ${e.c}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <code className="font-mono text-[12px] text-[#3b3f45]">{e.t}</code>
                    <span className="text-[11.5px] text-mute">{e.time}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[#5b5f66]">{e.d}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="站点健康度" desc="近 24 小时" />
        <div className="grid grid-cols-4 gap-px bg-line">
          {[
            ['apkpure.com', 99.1, 'green'],
            ['uptodown.com', 97.4, 'green'],
            ['wandoujia.com', 82.6, 'amber'],
            ['apkmirror.com', 95.0, 'green'],
          ].map(([s, v, tone]) => (
            <div key={s as string} className="bg-white px-5 py-4">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">{s}</span>
                <Badge tone={tone as any} dot>{tone === 'green' ? '健康' : '限流'}</Badge>
              </div>
              <div className="mt-3 flex h-8 items-end gap-[3px]">
                {Array.from({ length: 24 }).map((_, i) => {
                  const h = 40 + ((i * 37 + (s as string).length * 13) % 60)
                  const bad = tone === 'amber' && (i === 15 || i === 16 || i === 19)
                  return <span key={i} className={`flex-1 rounded-[2px] ${bad ? 'bg-[#f2b85c]' : 'bg-[#c9d3ff]'}`} style={{ height: `${h}%` }} />
                })}
              </div>
              <div className="mt-2 text-[12px] text-mute">成功率 {v}%</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
