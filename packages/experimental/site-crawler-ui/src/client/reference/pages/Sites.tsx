// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useRef, useState } from 'react'
import { Plus, Search, Pencil, Trash2, ImagePlus, ExternalLink, X, ZoomIn } from 'lucide-react'
import { Card, Button, Field, FilterBar, FilterField, Input, Textarea, Modal, Th, Td, Empty, cx } from '../ui.tsx'
import { useStore, uid, now, WM_LABEL, IMG, type Site, type WmPos } from '../store.tsx'

const POS: WmPos[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br']
const posCls: Record<WmPos, string> = {
  tl: 'top-2 left-2', tc: 'top-2 left-1/2 -translate-x-1/2', tr: 'top-2 right-2',
  ml: 'top-1/2 left-2 -translate-y-1/2', mc: 'top-1/2 left-1/2 -translate-1/2', mr: 'top-1/2 right-2 -translate-y-1/2',
  bl: 'bottom-2 left-2', bc: 'bottom-2 left-1/2 -translate-x-1/2', br: 'bottom-2 right-2',
}
export const wmPosClass = posCls

const blank = (): Site => ({ id: '', revision: 0, name: '', url: '', note: '', enabled: true, wmPos: 'br', createdAt: '', updatedAt: '' })

export default function Sites() {
  const { sites, rules, tasks, toastMsg, saveSite, deleteSite, loading, loadError, refresh } = useStore()
  const [kw, setKw] = useState('')
  const [edit, setEdit] = useState<Site | null>(null)
  const [del, setDel] = useState<Site | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const list = sites.filter((s) => (s.name + s.url + s.note).toLowerCase().includes(kw.toLowerCase()))

  const pickFile = (f?: File) => {
    if (!f || !edit) return
    const r = new FileReader()
    r.onload = () => setEdit({ ...edit, watermark: String(r.result), watermarkName: f.name })
    r.readAsDataURL(f)
  }

  const valid = edit && edit.name.trim() && /^https?:\/\/\S+$/.test(edit.url.trim())
  const save = async () => {
    if (!edit || !valid) return
    const editing = Boolean(edit.id)
    if (!await saveSite(edit)) return
    toastMsg(editing ? '站点已更新' : '站点已添加')
    setEdit(null)
  }

  return (
    <div className="space-y-4">
      <FilterBar actions={<Button variant="primary" onClick={() => setEdit(blank())}><Plus className="size-3.5" /> 新增站点</Button>}>
        <FilterField label="关键词" className="w-80"><div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3">
          <Search className="size-3.5 text-mute" />
          <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜索站点名称、网址、备注" className="flex-1 text-[13px] outline-none placeholder:text-[#b0b4ba]" />
        </div></FilterField>
      </FilterBar>

      {loadError && <div role="alert" className="flex items-center justify-between rounded-lg border border-[#f2b85c] bg-[#fff4e0] px-4 py-2.5 text-[13px] text-[#b36b00]"><span>站点数据加载失败：{loadError}</span><Button variant="outline" onClick={() => { void refresh() }}>重试</Button></div>}

      <Card className="overflow-hidden">
        <table className="w-full">
          <thead className="border-b border-line bg-[#fafbfc]">
            <tr><Th>站点名称</Th><Th>网址</Th><Th>备注</Th><Th>水印图</Th><Th>水印位置</Th><Th>采集规则</Th><Th>创建时间</Th><Th className="text-right">操作</Th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((s) => {
              const rc = rules.filter((r) => r.siteId === s.id).length
              return (
                <tr key={s.id} className="hover:bg-[#fafbfc]">
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-[#eef1ff] text-[13px] font-semibold text-brand">{s.name.slice(0, 1)}</span>
                      <span className="font-medium">{s.name}</span>
                    </div>
                  </Td>
                  <Td><a href={s.url} target="_blank" className="inline-flex items-center gap-1 font-mono text-[12.5px] text-[#4b4f56] hover:text-brand">{s.url.replace(/^https?:\/\//, '')} <ExternalLink className="size-3" /></a></Td>
                  <Td className="max-w-[220px] truncate text-[#5b5f66]">{s.note || <span className="text-mute">—</span>}</Td>
                  <Td>
                    {s.watermark ? (
                      <img src={s.watermark} className="h-7 max-w-[90px] rounded border border-line bg-[repeating-conic-gradient(#f0f1f3_0_25%,#fff_0_50%)] bg-[length:10px_10px] object-contain" />
                    ) : <span className="text-[12.5px] text-mute">未设置</span>}
                  </Td>
                  <Td><PosMini pos={s.wmPos} dim={!s.watermark} /></Td>
                  <Td className="tabular-nums text-[#5b5f66]">{rc ? `${rc} 条` : <span className="text-mute">未配置</span>}</Td>
                  <Td className="text-[12.5px] text-mute tabular-nums">{s.createdAt}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" className="h-7 px-2" onClick={() => setEdit({ ...s })}><Pencil className="size-3.5" /> 编辑</Button>
                      <Button variant="ghost" className="h-7 px-2 text-[#c93a32] hover:bg-[#fdf4f3]" onClick={() => setDel(s)}><Trash2 className="size-3.5" /></Button>
                    </div>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!list.length && <Empty text={loading ? '正在加载站点' : kw ? '没有匹配的站点' : '还没有站点'} action={!loading && !kw && <Button variant="primary" onClick={() => setEdit(blank())}><Plus className="size-3.5" /> 新增站点</Button>} />}
      </Card>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? '编辑站点' : '新增站点'}
        width={920}
        footer={<><Button variant="outline" onClick={() => setEdit(null)}>取消</Button><Button variant="primary" disabled={!valid} onClick={() => { void save() }}>保存</Button></>}
      >
        {edit && (
          <div className="grid gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr) 280px' }}>
            <div className="grid grid-cols-2 content-start gap-4">
              <Field label="站点名称" required><Input value={edit.name} onChange={(v) => setEdit({ ...edit, name: v })} placeholder="例如：APKPure" /></Field>
              <Field label="网址" required hint={edit.url && !/^https?:\/\/\S+$/.test(edit.url) ? <span className="text-[#c93a32]">请输入以 http:// 或 https:// 开头的网址</span> : undefined}>
                <Input value={edit.url} onChange={(v) => setEdit({ ...edit, url: v })} placeholder="https://" mono />
              </Field>
              <div className="col-span-2"><Field label="备注"><Textarea rows={2} value={edit.note} onChange={(v) => setEdit({ ...edit, note: v })} placeholder="可选，如站点特点、采集注意事项" /></Field></div>
              <div className="col-span-2"><Field label="水印图" hint="PNG / SVG 透明背景，采集图片时叠加">
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
                {edit.watermark ? (
                  <div className="flex items-center gap-3 rounded-lg border border-line p-2">
                    <button type="button" title="点击放大预览" onClick={() => setPreview(edit.watermark!)} className="group relative h-12 w-28 shrink-0 overflow-hidden rounded bg-[repeating-conic-gradient(#f0f1f3_0_25%,#fff_0_50%)] bg-[length:10px_10px]">
                      <img src={edit.watermark} className="size-full object-contain" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white opacity-0 transition-opacity group-hover:opacity-100"><ZoomIn className="size-4" /></span>
                    </button>
                    <span className="flex-1 truncate text-[12.5px] text-[#4b4f56]">{edit.watermarkName}</span>
                    <Button variant="ghost" className="h-7 px-2" onClick={() => fileRef.current?.click()}>更换</Button>
                    <Button variant="ghost" className="h-7 px-2" onClick={() => setEdit({ ...edit, watermark: undefined, watermarkName: undefined })}><X className="size-3.5" /></Button>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#d6d9de] text-[12.5px] text-mute hover:border-brand hover:text-brand">
                    <ImagePlus className="size-5" /> 点击上传水印图
                  </button>
                )}
              </Field></div>
            </div>
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-[#4b4f56]">水印位置</div>
              <div className="grid grid-cols-3 gap-1.5">
                {POS.map((p) => (
                  <button key={p} type="button" onClick={() => setEdit({ ...edit, wmPos: p })} className={cx('h-9 rounded-lg border text-[12px]', edit.wmPos === p ? 'border-brand bg-[#eef1ff] font-medium text-brand' : 'border-line text-[#5b5f66] hover:bg-[#f7f7f8]')}>
                    {WM_LABEL[p]}
                  </button>
                ))}
              </div>
              <div className="mt-4 mb-1.5 text-[12px] font-medium text-[#4b4f56]">效果预览</div>
              <button type="button" title="点击放大预览" onClick={() => setPreview(IMG[0])} className="group relative block aspect-[4/3] w-full overflow-hidden rounded-lg border border-line text-left">
                <img src={IMG[0]} className="size-full object-cover" />
                {edit.watermark ? <img src={edit.watermark} className={cx('absolute h-6', posCls[edit.wmPos])} /> : <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-[12px] text-white">上传水印后预览</span>}
                <span className="absolute right-2 bottom-2 flex size-7 items-center justify-center rounded-full bg-[#1f2329]/25 text-white opacity-0 transition-opacity group-hover:opacity-100"><ZoomIn className="size-4" /></span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="图片预览" className="fixed inset-0 flex items-center justify-center bg-[#0f1115]/90 p-6" style={{ zIndex: 70 }} onClick={() => setPreview(null)}>
          <button type="button" aria-label="关闭图片预览" onClick={() => setPreview(null)} className="absolute top-5 right-6 flex size-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"><X className="size-5" /></button>
          <img src={preview} className="max-h-full max-w-full rounded-lg object-contain shadow-[0_20px_60px_rgba(0,0,0,0.18)]" onClick={(event) => event.stopPropagation()} />
        </div>
      )}

      <Modal open={!!del} onClose={() => setDel(null)} title="删除站点" width={420}
        footer={<><Button variant="outline" onClick={() => setDel(null)}>取消</Button><Button variant="danger" onClick={() => { void (async () => { if (!del || !await deleteSite(del)) return; setDel(null); toastMsg('站点已删除') })() }}>确认删除</Button></>}>
        <p className="text-[13.5px] leading-relaxed text-[#4b4f56]">
          确定删除站点 <b>{del?.name}</b> 吗？
          {del && tasks.some((t) => t.siteId === del.id) && <span className="mt-2 block text-[12.5px] text-[#b36b00]">该站点有关联的采集任务，删除后这些任务将无法继续执行。</span>}
        </p>
      </Modal>
    </div>
  )
}

function PosMini({ pos, dim }: { pos: WmPos; dim?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-[12.5px]', dim ? 'text-mute' : 'text-[#4b4f56]')}>
      <span className="grid size-5 grid-cols-3 gap-px rounded-[3px] border border-line p-[2px]">
        {POS.map((p) => <span key={p} className={cx('rounded-[1px]', p === pos ? (dim ? 'bg-[#c0c4ca]' : 'bg-brand') : 'bg-[#eef0f3]')} />)}
      </span>
      {WM_LABEL[pos]}
    </span>
  )
}
