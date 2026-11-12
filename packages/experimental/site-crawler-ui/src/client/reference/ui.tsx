// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useState, type ReactNode } from 'react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-xl border border-line bg-white', className)}>{children}</div>
}

export function CardHead({ title, desc, right }: { title: ReactNode; desc?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
      <div>
        <div className="text-[14px] font-semibold text-ink">{title}</div>
        {desc && <div className="mt-0.5 text-[12px] text-mute">{desc}</div>}
      </div>
      {right}
    </div>
  )
}

type Tone = 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'violet'
const tones: Record<Tone, string> = {
  gray: 'bg-[#f2f3f5] text-[#5b5f66]',
  blue: 'bg-[#eef1ff] text-brand',
  green: 'bg-[#e8f7ee] text-[#1a8a4a]',
  amber: 'bg-[#fff4e0] text-[#b36b00]',
  red: 'bg-[#fdeceb] text-[#c93a32]',
  violet: 'bg-[#f3edff] text-[#6b46d6]',
}

export function Badge({ tone = 'gray', children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium', tones[tone])}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export function Button({
  children,
  variant = 'ghost',
  className,
  onClick,
  disabled,
}: {
  children: ReactNode
  variant?: 'primary' | 'ghost' | 'outline' | 'danger'
  className?: string
  onClick?: () => void
  disabled?: boolean
}) {
  const v = {
    primary: 'bg-brand text-white hover:bg-[#3d5ae8] shadow-[0_1px_0_rgba(0,0,0,0.04)]',
    outline: 'border border-line bg-white text-ink hover:bg-[#f7f7f8]',
    ghost: 'text-[#4b4f56] hover:bg-[#f2f3f5]',
    danger: 'border border-line bg-white text-[#c93a32] hover:bg-[#fdf4f3]',
  }[variant]
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx('inline-flex h-8 shrink-0 disabled:pointer-events-none disabled:opacity-45 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors', v, className)}
    >
      {children}
    </button>
  )
}

export function Progress({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'green' | 'amber' }) {
  const c = { brand: 'bg-brand', green: 'bg-[#22a35a]', amber: 'bg-[#e89a1c]' }[tone]
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef0f3]">
      <div className={cx('h-full rounded-full', c)} style={{ width: `${value}%` }} />
    </div>
  )
}

export function Toggle({ on, onChange }: { on?: boolean; onChange?: (v: boolean) => void }) {
  return (
    <span role="switch" aria-checked={!!on} onClick={() => onChange?.(!on)} className={cx('relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer rounded-full transition-colors', on ? 'bg-brand' : 'bg-[#d9dce1]')}>
      <span className={cx('absolute top-[2px] size-[14px] rounded-full bg-white shadow transition-all', on ? 'left-[16px]' : 'left-[2px]')} />
    </span>
  )
}

export function Field({ label, children, hint, required }: { label: string; children: ReactNode; hint?: ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-[12px] font-medium text-[#4b4f56]">{label}{required && <span className="ml-0.5 text-[#c93a32]">*</span>}</div>
      {children}
      {hint && <div className="mt-1 text-[11.5px] text-mute">{hint}</div>}
    </label>
  )
}

export function FilterBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4"><div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">{children}</div>{actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}</div>
}

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={cx('min-w-0', className)}><div className="mb-1.5 text-[12px] font-medium text-[#4b4f56]">{label}</div>{children}</div>
}

const inputCls =
  'h-9 w-full rounded-lg border border-line bg-white px-3 text-[13px] text-ink outline-none placeholder:text-[#b0b4ba] focus:border-brand focus:ring-3 focus:ring-brand/10 disabled:bg-[#f6f7f9] disabled:text-mute'

export function Input({
  value, onChange, mono, placeholder, type, disabled,
}: { value?: string | number; onChange?: (v: string) => void; mono?: boolean; placeholder?: string; type?: string; disabled?: boolean }) {
  const controlled = onChange ? { value: value ?? '', onChange: (e: any) => onChange(e.target.value) } : { defaultValue: value }
  return <input {...controlled} type={type} disabled={disabled} placeholder={placeholder} className={cx(inputCls, mono && 'font-mono text-[12.5px]')} />
}

export function Textarea({ value, onChange, rows = 6, mono, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; mono?: boolean; placeholder?: string }) {
  return (
    <textarea
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={cx(inputCls, 'h-auto resize-none py-2 leading-relaxed', mono && 'font-mono text-[12.5px]')}
    />
  )
}

export function Select({ value, onChange, options, placeholder }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <div className="relative">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputCls, 'appearance-none pr-8', !value && 'text-[#b0b4ba]')}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-mute" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
    </div>
  )
}

export function Modal({ open, onClose, title, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: number }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f2329]/25 p-6 backdrop-blur-[1px]" onClick={onClose}>
      <div className="max-h-full w-full overflow-hidden rounded-2xl bg-white shadow-[0_20px_60px_rgba(0,0,0,0.18)]" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="rounded-md p-1 text-mute hover:bg-[#f2f3f5]">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="scroll-thin max-h-[70vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line bg-[#fafbfc] px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Drawer({ open, onClose, title, children, footer, width = 760 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1f2329]/20" onClick={onClose}>
      <div className="flex h-full w-full flex-col bg-white shadow-[-12px_0_40px_rgba(0,0,0,0.12)]" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="rounded-md p-1 text-mute hover:bg-[#f2f3f5]">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto p-6">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-[#f2f3f5] p-0.5 text-[12.5px]">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx('rounded-md px-3 py-1.5', o.value === value ? 'bg-white font-medium text-ink shadow-sm' : 'text-[#5b5f66] hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-14 text-[13px] text-mute">
      {text}
      {action}
    </div>
  )
}

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, pageSizes = [10, 20, 50] }: { page: number; pageSize: number; total: number; onPageChange: (page: number) => void; onPageSizeChange?: (pageSize: number) => void; pageSizes?: readonly number[] }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const [jump, setJump] = useState(String(page))
  useEffect(() => setJump(String(page)), [page])
  const commitJump = () => {
    const value = Number(jump)
    if (Number.isInteger(value) && value >= 1 && value <= pages) onPageChange(value)
    else setJump(String(page))
  }
  const candidates = [...new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2])].filter(value => value >= 1 && value <= pages).sort((a, b) => a - b)
  return <div className="flex flex-wrap items-center justify-end gap-2 text-[12.5px] text-mute">
    <span className="mr-1">共 {total} 条</span>
    {onPageSizeChange && <select value={pageSize} onChange={event => onPageSizeChange(Number(event.target.value))} className="h-8 rounded-md border border-line bg-white px-2 text-[12.5px] text-ink outline-none hover:border-[#c9ccd2] focus:border-brand">
      {pageSizes.map(size => <option key={size} value={size}>{size} 条/页</option>)}
    </select>}
    <button disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="flex size-8 items-center justify-center rounded-md border border-line bg-white text-ink hover:bg-[#f7f7f8] disabled:cursor-not-allowed disabled:opacity-40" aria-label="上一页"><svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6" /></svg></button>
    {candidates.map((value, index) => <span key={value} className="contents">{index > 0 && value - candidates[index - 1]! > 1 && <span className="px-0.5">•••</span>}<button onClick={() => onPageChange(value)} className={cx('flex size-8 items-center justify-center rounded-md border text-[12.5px] tabular-nums', value === page ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:bg-[#f7f7f8]')}>{value}</button></span>)}
    <button disabled={page >= pages} onClick={() => onPageChange(page + 1)} className="flex size-8 items-center justify-center rounded-md border border-line bg-white text-ink hover:bg-[#f7f7f8] disabled:cursor-not-allowed disabled:opacity-40" aria-label="下一页"><svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6" /></svg></button>
    <span className="ml-1">前往</span><input value={jump} inputMode="numeric" onChange={event => setJump(event.target.value.replace(/\D/g, ''))} onBlur={commitJump} onKeyDown={event => { if (event.key === 'Enter') commitJump() }} className="h-8 w-12 rounded-md border border-line bg-white px-1 text-center text-[12.5px] text-ink outline-none focus:border-brand" /><span>页</span>
  </div>
}

export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded-[5px] bg-[#f2f3f5] px-1.5 py-0.5 font-mono text-[12px] text-[#3b3f45]">{children}</code>
}

export function Stat({ label, value, sub, subTone }: { label: string; value: string; sub?: string; subTone?: 'up' | 'down' }) {
  return (
    <Card className="px-5 py-4">
      <div className="text-[12px] text-mute">{label}</div>
      <div className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink tabular-nums">{value}</div>
      {sub && (
        <div className={cx('mt-1 text-[12px]', subTone === 'up' ? 'text-[#1a8a4a]' : subTone === 'down' ? 'text-[#c93a32]' : 'text-mute')}>{sub}</div>
      )}
    </Card>
  )
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cx('px-4 py-2.5 text-left text-[12px] font-medium text-mute', className)}>{children}</th>
}
export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx('px-4 py-3 align-middle text-[13px] text-ink', className)}>{children}</td>
}
