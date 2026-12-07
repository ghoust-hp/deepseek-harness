// @ts-nocheck — preserved from the user-supplied Figma export and connected to the real Host API.
import { useEffect, useState } from 'react'
import { Database, Plus, Loader2, RefreshCw, Trash2, Pencil } from 'lucide-react'
import { FieldMappingId, SyncTargetId } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { useDestructiveAction, Card, CardHead, Badge, Button, ConnectionFeedback, Field, Input, Modal, Select, Th, Td, Empty, cx } from '../ui.tsx'
import { FIXED_DETAIL_FIELD_META, useStore } from '../store.tsx'

const baseSourceOptions = [
  { value: '', label: '不映射 · 使用目标数据库默认值', detail: '未建立映射' },
  { value: 'title', label: 'title · 文章标题', detail: '本地采集记录标题' },
  { value: 'sourceUrl', label: 'sourceUrl · 详情原始地址', detail: '采集内容的来源网址' },
  { value: 'createdAt', label: 'createdAt · 采集时间', detail: '本地记录创建时间' },
  { value: 'unix:now', label: '当前时间戳 · 自动生成', detail: '同步时生成 Unix 时间戳' },
  { value: 'const:', label: '固定值 · 空字符串', detail: '始终写入空字符串' },
  { value: 'const:0', label: '固定值 · 0', detail: '始终写入 0' },
  { value: 'const:1', label: '固定值 · 1', detail: '始终写入 1' },
  { value: 'const:5', label: '固定值 · 5', detail: '始终写入 5' },
  { value: 'const:admin', label: '固定值 · admin', detail: '始终写入 admin' },
  { value: 'content:255', label: 'content · 原始内容前 255 字', detail: '截取本地原始内容前 255 字' },
  { value: 'rewrite:content', label: 'rewrittenContent · 仿写后内容', detail: 'AI 仿写完成后的正文' },
  { value: 'resource:thumb', label: 'thumbLocalPath · 本地缩略图', detail: '已下载到本地的缩略图地址' },
  { value: 'resource:photos-json', label: 'photosLocal · 本地组图', detail: '按目标格式生成组图 JSON' },
  { value: 'parent:id', label: 'parentId · 主表新增 ID', detail: 'v9_download_cg 新增记录 ID' },
  ...FIXED_DETAIL_FIELD_META.map(([key, label]) => ({ value: `fields.${key}`, label: `${key} · ${label}`, detail: `详情数据字段：${label}` })),
  { value: 'fields.content', label: 'content · 原始内容', detail: '详情页采集的原始正文' },
]

const fixedTables = ['v9_download_cg', 'v9_download_cg_data']
const requiredTables = [...fixedTables, 'v9_category']
const mainDefaults = { catid: 'const:0', typeid: 'const:0', title: 'fields.title', style: 'const:', thumb: 'resource:thumb', keywords: 'fields.keywords', description: 'content:255', posids: 'const:0', url: 'sourceUrl', username: 'const:admin', inputtime: 'unix:now', updatetime: 'unix:now', apkname: 'fields.apkname', apkpgname: 'fields.apkpgname', md5value: 'fields.md5value', product: 'fields.product', version: 'fields.version', filesize: 'fields.filesize', stars: 'const:5', seokeyword: 'fields.seokeyword', listshow: 'const:1', apptitle: 'fields.apptitle', byteType: 'fields.byteType', bah: 'fields.bah', ori_url: 'sourceUrl' }
const dataDefaults = { id: 'parent:id', content: 'rewrite:content', downfiles: 'resource:apk', photos: 'resource:photos-json' }
const detailFieldNames = new Set(FIXED_DETAIL_FIELD_META.map(([key]) => key))

function createDefaultMapping(table, columns) {
  const configured = table === 'v9_download_cg' ? mainDefaults : dataDefaults
  return Object.fromEntries(columns.flatMap((column) => {
    const value = configured[column.name] ?? (detailFieldNames.has(column.name) ? `fields.${column.name}` : '')
    return value ? [[column.name, value]] : []
  }))
}

const emptyTargetDraft = { id: '', createdAt: '', name: '', host: '', port: '3306', database: '', username: '', password: '', imageOrigin: '', apkDownloadPrefix: '', hasPassword: false }

export default function Sync({ t }) {
  const sourceOptions = [...baseSourceOptions, { value: 'resource:apk', label: t('apkMapping'), detail: t('apkMappingHint') }, { value: 'fields.downloadUrl', label: t('downloadUrl'), detail: 'fields.downloadUrl' }]
  const store = useStore()
  const [confirmDeletion, deletionDialog] = useDestructiveAction()
  const [selectedTarget, setSelectedTarget] = useState(store.syncTargets[0]?.id ?? '')
  const [targetOpen, setTargetOpen] = useState(false)
  const [testStatus, setTestStatus] = useState('')
  const [mappingOpen, setMappingOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tables, setTables] = useState([])
  const [columns, setColumns] = useState([])
  const [targetDraft, setTargetDraft] = useState(emptyTargetDraft)
  const [mappingDraft, setMappingDraft] = useState({ id: '', targetId: '', table: '', fields: {}, createdAt: '' })
  useEffect(() => { if (!selectedTarget && store.syncTargets[0]) setSelectedTarget(store.syncTargets[0].id) }, [selectedTarget, store.syncTargets])

  const openTarget = (target) => {
    setError('')
    setTestStatus('')
    setTargetDraft(target ? { ...target, port: String(target.port), password: '', apkDownloadPrefix: target.apkDownloadPrefix ?? '', imageOrigin: target.imageOrigin ?? '' } : emptyTargetDraft)
    setTargetOpen(true)
  }
  const targetRecord = () => {
    const timestamp = new Date().toISOString()
    const { id, createdAt, name, host, port, database, username, password, imageOrigin, apkDownloadPrefix } = targetDraft
    return { id: SyncTargetId(id || crypto.randomUUID()), name: name.trim(), host: host.trim(), port: Number(port), database: database.trim(), username: username.trim(), password, apkDownloadPrefix: apkDownloadPrefix.trim() || undefined, imageOrigin: imageOrigin.trim() || undefined, createdAt: createdAt || timestamp, updatedAt: timestamp }
  }
  const testTarget = async () => {
    setBusy(true); setError('')
    try {
      const target = targetRecord(); const tested = await store.testSyncTarget(target)
      if (!tested.ok) { setTestStatus(`连接失败：${tested.message}`); return }
      const missing = requiredTables.filter(table => !tested.value.includes(table))
      setTables(tested.value); setTestStatus(missing.length ? `连接失败：缺少必需表 ${missing.join('、')}` : '连接成功，3 张必需表均可用')
    } finally { setBusy(false) }
  }
  const saveTarget = async () => {
    setBusy(true); setError('')
    try {
      const target = targetRecord(); const saved = await store.saveSyncTarget(target)
      if (!saved.ok) return setError(`保存失败：${saved.message}`)
      setSelectedTarget(target.id); setTargetOpen(false); setTestStatus('')
    } finally { setBusy(false) }
  }
  const openMapping = async () => {
    if (!selectedTarget) return setError('请先选择目标库')
    const target = store.syncTargets.find(item => item.id === selectedTarget); if (!target) return
    const { hasPassword: _hasPassword, ...configuration } = target
    setBusy(true); setError(''); const tested = await store.testSyncTarget({ ...configuration, password: '' }); setBusy(false)
    if (!tested.ok) return setError(`读取表失败：${tested.message}`)
    setTables(tested.value.filter(table => fixedTables.includes(table))); setColumns([]); setMappingDraft({ id: '', targetId: selectedTarget, table: '', fields: {}, createdAt: '' }); setMappingOpen(true)
  }
  const editMapping = async (mapping) => {
    setMappingOpen(true); setBusy(true); setError('')
    const result = await store.loadMysqlColumns(mapping.targetId, mapping.table); setBusy(false)
    if (!result.ok) { setMappingOpen(false); return setError(`读取字段失败：${result.message}`) }
    setTables(fixedTables); setColumns(result.value)
    setMappingDraft({ id: mapping.id, targetId: mapping.targetId, table: mapping.table, fields: { ...mapping.fields }, createdAt: mapping.createdAt })
  }
  const selectTable = async (table) => {
    setMappingDraft({ ...mappingDraft, targetId: selectedTarget, table, fields: {} }); setColumns([]); if (!table) return
    setBusy(true); const result = await store.loadMysqlColumns(selectedTarget, table); setBusy(false)
    if (!result.ok) return setError(`读取字段失败：${result.message}`)
    setColumns(result.value)
    const saved = store.fieldMappings.find(item => item.targetId === selectedTarget && item.table === table)?.fields
    setMappingDraft({ ...mappingDraft, targetId: selectedTarget, table, fields: saved ? { ...saved } : createDefaultMapping(table, result.value) })
  }
  const saveMapping = async () => {
    const timestamp = new Date().toISOString(); const fields = Object.fromEntries(Object.entries(mappingDraft.fields).filter(([, value]) => value))
    const result = await store.saveFieldMapping({ id: FieldMappingId(mappingDraft.id || crypto.randomUUID()), targetId: SyncTargetId(mappingDraft.targetId), table: mappingDraft.table, fields, createdAt: mappingDraft.createdAt || timestamp, updatedAt: timestamp })
    if (!result.ok) return setError(`保存映射失败：${result.message}`); setMappingOpen(false)
  }
  const selectedMappings = store.fieldMappings.filter(item => item.targetId === selectedTarget)

  return <div className="space-y-5">
    {deletionDialog}
    {error && !targetOpen && <div className="rounded-lg border border-[#f2c6c2] bg-[#fff8f7] px-3 py-2 text-[12.5px] text-[#c93a32]">{error}</div>}
    <div className="grid grid-cols-4 gap-4">
      {store.syncTargets.map((target) => {
        return <Card key={target.id} className={cx('cursor-pointer p-4', selectedTarget === target.id && 'border-brand/50 ring-3 ring-brand/8')}>
          <div onClick={() => setSelectedTarget(target.id)}>
            <div className="flex items-start justify-between">
              <div className="flex size-9 items-center justify-center rounded-lg bg-[#f2f3f5]"><Database className="size-4 text-[#4b4f56]" /></div>
              <Badge tone="green" dot>已连接</Badge>
            </div>
            <div className="mt-3 text-[14px] font-semibold">{target.name}</div>
            <div className="text-[12px] text-mute">MySQL 5.7 · <span className="font-mono">{target.host}:{target.port}</span></div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[12px] text-mute">
            <span>数据库：{target.database}</span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" onClick={() => openTarget(target)}><Pencil className="size-3.5" /> 编辑</Button>
              <button type="button" onClick={() => confirmDeletion({ title: '删除目标库', children: `确定删除目标库“${target.name}”及其字段映射吗？`, onConfirm: async () => { const result = await store.deleteSyncTarget(target.id); if (!result.ok) throw new Error(result.message) } })} className="rounded-md p-1 text-mute hover:bg-[#fdf4f3] hover:text-[#c93a32]" title="删除目标库"><Trash2 className="size-3.5" /></button>
            </div>
          </div>
        </Card>
      })}
      <button onClick={() => openTarget()} className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#d6d9de] text-[13px] text-mute hover:border-brand hover:text-brand"><Plus className="size-5" /> 添加目标库</button>
    </div>
    <Card><CardHead title="字段映射" desc="本地详情字段 → MySQL 目标表字段" right={<Button variant="primary" disabled={!selectedTarget} onClick={() => void openMapping()}><Plus className="size-3.5" /> 新增映射</Button>} />
      {selectedMappings.length ? <div className="crawler-table-overflow"><table className="w-full"><thead className="border-b border-line bg-[#fafbfc]"><tr><Th>目标表</Th><Th>已映射字段</Th><Th>目标库</Th><Th className="text-right">操作</Th></tr></thead><tbody className="divide-y divide-line">{selectedMappings.map(mapping => <tr key={mapping.id}><Td className="font-mono">{mapping.table}</Td><Td>{Object.keys(mapping.fields).length} 个</Td><Td>{store.syncTargets.find(item => item.id === mapping.targetId)?.name}</Td><Td className="text-right"><div className="flex justify-end gap-1"><Button variant="ghost" onClick={() => void editMapping(mapping)}><Pencil className="size-3.5" /> 编辑</Button><Button variant="ghost" className="text-[#c93a32]" onClick={() => confirmDeletion({ title: '删除字段映射', children: `确定删除“${mapping.table}”的字段映射吗？`, onConfirm: async () => { const result = await store.deleteFieldMapping(mapping.id); if (!result.ok) throw new Error(result.message) } })}><Trash2 className="size-3.5" /> 删除</Button></div></Td></tr>)}</tbody></table></div> : <Empty text="选择目标库后，新增 v9_download_cg 和 v9_download_cg_data 的字段映射" />}</Card>
    <Modal open={targetOpen} onClose={() => { setTargetOpen(false); setTestStatus('') }} title={targetDraft.id ? '编辑 MySQL 5.7 目标库' : '添加 MySQL 5.7 目标库'} footer={<><Button variant="outline" onClick={() => { setTargetOpen(false); setTestStatus('') }}>取消</Button><Button variant="outline" disabled={busy || !targetDraft.host || !targetDraft.database || !targetDraft.username} onClick={() => void testTarget()}>{busy && <Loader2 className="size-3.5 animate-spin" />} 测试连接</Button><Button variant="primary" disabled={busy || !targetDraft.name || !targetDraft.host || !targetDraft.database || !targetDraft.username} onClick={() => void saveTarget()}>保存</Button></>}><div className="space-y-4"><div className="grid grid-cols-2 gap-4"><Field label="配置名称" required><Input value={targetDraft.name} onChange={name => setTargetDraft({ ...targetDraft, name })} /></Field><Field label="数据库" required><Input value={targetDraft.database} onChange={database => setTargetDraft({ ...targetDraft, database })} /></Field><Field label="主机" required><Input value={targetDraft.host} onChange={host => setTargetDraft({ ...targetDraft, host })} /></Field><Field label="端口" required><Input value={targetDraft.port} onChange={port => setTargetDraft({ ...targetDraft, port })} /></Field><Field label="用户名" required><Input value={targetDraft.username} onChange={username => setTargetDraft({ ...targetDraft, username })} /></Field><Field label="密码"><Input type="password" placeholder={targetDraft.hasPassword ? '留空保留原密码' : undefined} value={targetDraft.password} onChange={password => setTargetDraft({ ...targetDraft, password })} /></Field></div><Field label="图片域名"><div className="crawler-input-append"><Input placeholder="https://pic.example.com" value={targetDraft.imageOrigin} onChange={imageOrigin => setTargetDraft({ ...targetDraft, imageOrigin })} /><span>/uploadfile</span></div></Field><Field label={t('apkPrefix')}><Input placeholder="https://example.com/download/" value={targetDraft.apkDownloadPrefix} onChange={apkDownloadPrefix => setTargetDraft({ ...targetDraft, apkDownloadPrefix })} /></Field>{error && <div role="alert" className="text-[#c93a32]">{error}</div>}{testStatus && <ConnectionFeedback success={testStatus.startsWith('连接成功')} message={testStatus} />}</div></Modal>
    <Modal open={mappingOpen} onClose={() => setMappingOpen(false)} width={980} title={mappingDraft.id ? '编辑字段映射' : '新增字段映射'} footer={<><Button variant="outline" onClick={() => setMappingOpen(false)}>取消</Button><Button variant="primary" disabled={!mappingDraft.table || !Object.values(mappingDraft.fields).some(Boolean)} onClick={() => void saveMapping()}>{mappingDraft.id ? '保存修改' : '保存映射'}</Button></>}>
      <div className="space-y-4">
        <Field label="目标数据库"><Input value={store.syncTargets.find(item => item.id === selectedTarget)?.name ?? ''} disabled /></Field>
        <Field label="选择目标表" required><Select value={mappingDraft.table} onChange={table => void selectTable(table)} placeholder="请选择目标数据库中的表" options={tables.map(table => ({ value: table, label: table }))} /></Field>
        {busy && <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-brand" /></div>}
        {columns.length > 0 && <Card className="overflow-hidden">
          <CardHead title={`字段映射 · ${mappingDraft.table}`} desc="左侧目标表字段保持不变，右侧选择本地原始字段建立映射" right={<Button variant="outline" onClick={() => setMappingDraft({ ...mappingDraft, fields: createDefaultMapping(mappingDraft.table, columns) })}><RefreshCw className="size-3.5" /> 按规则重新匹配</Button>} />
          <div className="grid grid-cols-2 border-b border-line bg-[#fafbfc] text-[12px] font-medium text-mute">
            <div className="border-r border-line px-4 py-2.5">目标表字段（固定）</div>
            <div className="px-4 py-2.5">本地原始字段（下拉匹配）</div>
          </div>
          <div className="scroll-thin max-h-[460px] overflow-y-auto divide-y divide-line">
            {columns.map((column) => {
              const selectedValue = mappingDraft.fields[column.name] ?? ''
              const selectedSource = sourceOptions.find(option => option.value === selectedValue) ?? sourceOptions[0]
              return <div key={column.name} className="grid min-h-[72px] grid-cols-2 items-stretch">
                <div className="min-w-0 border-r border-line bg-[#fcfcfd] px-4 py-3">
                  <div className="flex items-center gap-2"><span className="font-mono text-[12.5px] text-ink">{column.name}</span><span className="text-[11px] text-mute">{column.type}</span></div>
                  <div className="mt-0.5 truncate text-[11.5px] text-mute" title={column.comment || ''}>{column.comment || (column.nullable ? '可为空' : '使用数据库默认值或映射值')}</div>
                </div>
                <div className="min-w-0 px-4 py-2.5">
                  <Select value={selectedValue} onChange={(value) => {
                    const fields = { ...mappingDraft.fields }
                    if (value) fields[column.name] = value
                    else delete fields[column.name]
                    setMappingDraft({ ...mappingDraft, fields })
                  }} options={sourceOptions} />
                  <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11.5px] text-mute">
                    <span className={selectedValue ? 'text-[#1a8a4a]' : ''}>{selectedValue ? '已映射' : '未映射'}</span>
                    <span>·</span>
                    <span className="truncate" title={selectedSource.detail}>{selectedSource.detail}</span>
                  </div>
                </div>
              </div>})}
          </div>
        </Card>}
      </div>
    </Modal>
  </div>
}
