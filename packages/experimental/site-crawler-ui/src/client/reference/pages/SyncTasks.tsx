// @ts-nocheck — preserved from the user-supplied Figma export and connected to the real Host API.
import { useState } from 'react'
import { CheckCircle2, DatabaseZap, Loader2, Play, XCircle } from 'lucide-react'
import { Badge, Button, Card, CardHead, Empty, Field, FilterBar, FilterField, Modal, Select, Th, Td } from '../ui.tsx'
import { useStore } from '../store.tsx'

export default function SyncTasks() {
  const store = useStore()
  const [targetId, setTargetId] = useState('')
  const [status, setStatus] = useState('all')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const mappings = store.fieldMappings.filter(item => item.targetId === targetId)
  const runs = store.syncRuns.filter(run => (!targetId || run.targetId === targetId) && (status === 'all' || run.status === status))

  const run = async () => {
    setBusy(true)
    const result = await store.synchronize(targetId)
    setBusy(false)
    if (result.ok) setOpen(false)
  }

  return <div className="space-y-4">
    <FilterBar actions={<Button variant="primary" disabled={!store.syncTargets.length} onClick={() => setOpen(true)}><Play className="size-3.5" /> 新建同步任务</Button>}>
      <FilterField label="目标数据源" className="w-56"><Select value={targetId} onChange={setTargetId} placeholder="全部数据源" options={store.syncTargets.map(target => ({ value: target.id, label: target.name }))} /></FilterField>
      <FilterField label="同步状态" className="w-40"><Select value={status} onChange={setStatus} options={[{ value: 'all', label: '全部状态' }, { value: 'completed', label: '同步成功' }, { value: 'partial', label: '部分完成' }, { value: 'failed', label: '同步失败' }]} /></FilterField>
    </FilterBar>

    <Card>
      <CardHead title="同步任务记录" desc="每次执行生成独立批次，数据源配置与字段映射不会在这里修改" />
      {runs.length ? <table className="w-full"><thead className="border-b border-line bg-[#fafbfc]"><tr><Th>批次</Th><Th>目标数据源</Th><Th>写入数量</Th><Th>失败数量</Th><Th>状态</Th><Th>执行时间</Th><Th>说明</Th></tr></thead><tbody className="divide-y divide-line">{runs.map(runItem => <tr key={runItem.id}><Td className="font-mono text-[12px]">{runItem.id.slice(0, 8)}</Td><Td>{store.syncTargets.find(target => target.id === runItem.targetId)?.name ?? '已删除的数据源'}</Td><Td>{runItem.inserted}</Td><Td>{runItem.failed}</Td><Td>{runItem.status === 'completed' ? <Badge tone="green"><CheckCircle2 className="size-3" /> 成功</Badge> : <Badge tone="red"><XCircle className="size-3" /> {runItem.status === 'partial' ? '部分完成' : '失败'}</Badge>}</Td><Td className="text-mute">{new Date(runItem.createdAt).toLocaleString()}</Td><Td className="max-w-[300px] truncate text-mute" title={runItem.detail}>{runItem.detail || '—'}</Td></tr>)}</tbody></table> : <Empty text="暂无符合条件的同步任务" />}
    </Card>

    <Modal open={open} onClose={() => setOpen(false)} title="新建同步任务" width={520} footer={<><Button variant="outline" onClick={() => setOpen(false)}>取消</Button><Button variant="primary" disabled={!targetId || mappings.length < 2 || busy} onClick={() => void run()}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : <DatabaseZap className="size-3.5" />} 开始同步</Button></>}>
      <div className="space-y-4">
        <Field label="目标数据源" required><Select value={targetId} onChange={setTargetId} placeholder="请选择已配置的数据源" options={store.syncTargets.map(target => ({ value: target.id, label: target.name }))} /></Field>
        <div className="rounded-xl border border-line bg-[#fafbfc] p-4 text-[12.5px]">
          <div className="flex items-center justify-between"><span className="text-mute">同步范围</span><span>全部已采集数据</span></div>
          <div className="mt-2 flex items-center justify-between"><span className="text-mute">待同步数据</span><span>{store.articles.length} 条</span></div>
          <div className="mt-2 flex items-center justify-between"><span className="text-mute">字段映射</span><span className={mappings.length >= 2 ? 'text-[#1a8a4a]' : 'text-[#c93a32]'}>{mappings.length}/2 张目标表</span></div>
        </div>
        {targetId && mappings.length < 2 && <div className="rounded-lg border border-[#f2b85c] bg-[#fff4e0] px-3 py-2 text-[12.5px] text-[#b36b00]">请先在“数据源配置”中完成两张目标表的字段映射</div>}
      </div>
    </Modal>
  </div>
}
