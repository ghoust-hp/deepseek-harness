// @ts-nocheck — preserved verbatim from the user-supplied Figma export.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { createPortal } from 'react-dom'
import * as Dropdown from '@radix-ui/react-select'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import filterBarCss from './FilterBar.module.css'
import { QueryActions } from './QueryActions.tsx'
import './select.css'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('crawler-card rounded-xl border border-line bg-white', className)}>{children}</div>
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
    <span className={cx('crawler-badge inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium', tones[tone])}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

/**
 * @param props.success - whether the connection or directory request succeeded.
 * @param props.message - localized result displayed beside the tested configuration.
 * @returns an inline result with an icon and live announcement.
 */
export function ConnectionFeedback({ success, message }: { success: boolean; message: string }) {
  const Icon = success ? CircleCheck : CircleAlert
  return <div role={success ? 'status' : 'alert'} className="crawler-connection-feedback">
    <Icon size={16} aria-hidden="true" /><span>{message}</span>
  </div>
}

export function Button({
  children,
  variant = 'ghost',
  className,
  onClick,
  disabled,
  title,
}: {
  children: ReactNode
  variant?: 'primary' | 'ghost' | 'outline' | 'danger'
  className?: string
  onClick?: () => void
  disabled?: boolean
  title?: string
}) {
  const v = {
    primary: 'bg-brand text-white hover:bg-[#3d5ae8] shadow-[0_1px_0_rgba(0,0,0,0.04)]',
    outline: 'border border-line bg-white text-ink hover:bg-[#f7f7f8]',
    ghost: 'text-[#4b4f56] hover:bg-[#f2f3f5]',
    danger: 'border border-line bg-white text-[#c93a32] hover:bg-[#fdf4f3]',
  }[variant]
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={cx('crawler-button inline-flex h-8 shrink-0 disabled:pointer-events-none disabled:opacity-45 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors', v, className)}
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

/**
 * @param props.children - editable query fields.
 * @param props.actions - independent actions shown beside the form.
 * @param props.t - query and reset labels.
 * @param props.onQuery - apply the current query fields on submit.
 * @param props.onReset - restore the default query fields and results.
 * @returns a responsive query toolbar.
 */
export function FilterBar({ children, actions, t, onQuery, onReset }: PropsLocale<'siteCrawler'> & {
  children: ReactNode; actions?: ReactNode; onQuery: () => void; onReset: () => void
}) {
  return <div className="crawler-filter-bar flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4">
    <form className={filterBarCss.form} aria-label={t('query')} onSubmit={event => { event.preventDefault(); onQuery() }}>
      {children}
      <QueryActions t={t} onReset={onReset} />
    </form>
    {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
}

export function FilterField({ label, children, className, htmlFor }: { label: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return <div className={cx(filterBarCss.field, className)}><div className="mb-1.5 text-[12px] font-medium text-[#4b4f56]">
    {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
  </div>{children}</div>
}

const inputCls =
  'crawler-input h-9 w-full rounded-lg border border-line bg-white px-3 text-[13px] text-ink outline-none placeholder:text-[#b0b4ba] focus:border-brand focus:ring-3 focus:ring-brand/10 disabled:bg-[#f6f7f9] disabled:text-mute'

export function Input({
  value, onChange, mono, placeholder, type, disabled, step, id,
}: { value?: string | number; onChange?: (v: string) => void; mono?: boolean; placeholder?: string; type?: string; disabled?: boolean; step?: string | number; id?: string }) {
  const controlled = onChange ? { value: value ?? '', onChange: (e: any) => onChange(e.target.value) } : { defaultValue: value }
  return <input {...controlled} id={id} type={type} step={step} disabled={disabled} placeholder={placeholder} className={cx(inputCls, mono && 'font-mono text-[12.5px]')} />
}

export function Textarea({ value, onChange, rows = 6, mono, placeholder, maxLength }: { value: string; onChange?: (v: string) => void; rows?: number; mono?: boolean; placeholder?: string; maxLength?: number }) {
  return (
    <textarea
      value={value}
      rows={rows}
      maxLength={maxLength}
      placeholder={placeholder}
      readOnly={!onChange}
      onChange={onChange ? e => onChange(e.target.value) : undefined}
      className={cx(inputCls, 'h-auto resize-none py-2 leading-relaxed', mono && 'font-mono text-[12.5px]')}
    />
  )
}

export function Select({ value, onChange, options, placeholder, disabled, id }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; disabled?: boolean; id?: string }) {
  const empty = '__site_crawler_empty__'
  return (
    <Dropdown.Root value={value || (options.some(option => !option.value) ? empty : '')} onValueChange={next => onChange(next === empty ? '' : next)} disabled={disabled || !options.length}>
      <Dropdown.Trigger id={id} className={cx(inputCls, 'crawler-select-trigger')}>
        <span className="min-w-0 truncate"><Dropdown.Value placeholder={placeholder} /></span>
        <Dropdown.Icon className="shrink-0 text-mute">⌄</Dropdown.Icon>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content position="popper" sideOffset={5} collisionPadding={12} className="crawler-select-menu">
          <Dropdown.Viewport className="crawler-select-options">
            {(placeholder && !options.some(option => !option.value) ? [{ value: '', label: placeholder }, ...options] : options).map(option => (
              <Dropdown.Item key={option.value} value={option.value || empty} className="crawler-select-option">
                <Dropdown.ItemText>{option.label}</Dropdown.ItemText>
                <Dropdown.ItemIndicator aria-hidden>✓</Dropdown.ItemIndicator>
              </Dropdown.Item>
            ))}
          </Dropdown.Viewport>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  )
}

export function Modal({ open, onClose, title, closeLabel, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: string; closeLabel?: string; children: ReactNode; footer?: ReactNode; width?: number }) {
  const dialog = useRef<HTMLDivElement>(null)
  useModalLayer(dialog, open, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f2329]/25 p-6 backdrop-blur-[1px]" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={title} className="crawler-dialog max-h-full w-full overflow-hidden rounded-2xl bg-white shadow-[0_20px_60px_rgba(0,0,0,0.18)]" style={{ maxWidth: width }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="text-[15px] font-semibold">{title}</div>
          <button type="button" aria-label={closeLabel} onClick={onClose} className="rounded-md p-1 text-mute hover:bg-[#f2f3f5]">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="scroll-thin max-h-[70vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line bg-[#fafbfc] px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

type DestructiveAction = {
  title: string
  children: ReactNode
  onConfirm: () => void | Promise<void>
  confirmLabel?: string
}

export function DestructiveDialog({ open, onClose, title, children, onConfirm, confirmLabel = '确认删除' }: DestructiveAction & { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => {
    if (busy) return
    setError('')
    onClose()
  }
  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  return <Modal open={open} onClose={close} title={title} width={440}
    footer={<><Button variant="outline" disabled={busy} onClick={close}>取消</Button><Button variant="danger" disabled={busy} onClick={() => void confirm()}>{busy ? '处理中…' : confirmLabel}</Button></>}>
    <div className="space-y-3 text-[13.5px] leading-relaxed text-[#4b4f56]">
      {children}
      {error && <p role="alert" className="text-[#c93a32]">{error}</p>}
    </div>
  </Modal>
}

export function useDestructiveAction() {
  const [action, setAction] = useState<DestructiveAction | null>(null)
  const dialog = action && <DestructiveDialog {...action} open onClose={() => setAction(null)}
    onConfirm={async () => { await action.onConfirm(); setAction(null) }} />
  return [setAction, dialog] as const
}

export function Drawer({ open, onClose, title, children, footer, width = 760, fixedBody = false }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: number; fixedBody?: boolean }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1f2329]/20" onClick={onClose}>
      <div className="crawler-dialog flex h-full w-full flex-col bg-white shadow-[-12px_0_40px_rgba(0,0,0,0.12)]" style={{ maxWidth: width }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="rounded-md p-1 text-mute hover:bg-[#f2f3f5]">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className={cx('min-h-0 flex-1', fixedBody ? 'crawler-drawer-fixed-body' : 'scroll-thin overflow-y-auto p-6')}>{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-[#f2f3f5] p-0.5 text-[12.5px]">
      {options.map(o => (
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

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, pageSizes = [10, 20, 50], showTotal = true }: { page: number; pageSize: number; total: number; onPageChange: (page: number) => void; onPageSizeChange?: (pageSize: number) => void; pageSizes?: readonly number[]; showTotal?: boolean }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const [jump, setJump] = useState(String(page))
  useEffect(() => setJump(String(page)), [page])
  const commitJump = () => {
    const value = Number(jump)
    if (Number.isInteger(value) && value >= 1 && value <= pages) onPageChange(value)
    else setJump(String(page))
  }
  const candidates = [...new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2])].filter(value => value >= 1 && value <= pages).sort((a, b) => a - b)
  return <div className="crawler-pagination text-mute">
    {showTotal && <span className="crawler-pagination-total">共 {total} 条</span>}
    {onPageSizeChange && <div className="crawler-pagination-size"><Select value={String(pageSize)} onChange={value => onPageSizeChange(Number(value))} options={pageSizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></div>}
    <button disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="flex size-8 items-center justify-center rounded-md border border-line bg-white text-ink hover:bg-[#f7f7f8] disabled:cursor-not-allowed disabled:opacity-40" aria-label="上一页"><svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6" /></svg></button>
    {candidates.map((value, index) => <span key={value} className="contents">{index > 0 && value - candidates[index - 1]! > 1 && <span className="px-0.5">•••</span>}<button onClick={() => onPageChange(value)} className={cx('flex size-8 items-center justify-center rounded-md border text-[12.5px] tabular-nums', value === page ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:bg-[#f7f7f8]')}>{value}</button></span>)}
    <button disabled={page >= pages} onClick={() => onPageChange(page + 1)} className="flex size-8 items-center justify-center rounded-md border border-line bg-white text-ink hover:bg-[#f7f7f8] disabled:cursor-not-allowed disabled:opacity-40" aria-label="下一页"><svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6" /></svg></button>
    <span className="ml-1">前往</span><input value={jump} inputMode="numeric" onChange={event => setJump(event.target.value.replace(/\D/g, ''))} onBlur={commitJump} onKeyDown={(event) => { if (event.key === 'Enter') commitJump() }} className="crawler-pagination-jump h-8 w-12 rounded-md border border-line bg-white px-1 text-center text-[12.5px] text-ink outline-none focus:border-brand" /><span>页</span>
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
export function Td({ children, className, title }: { children?: ReactNode; className?: string; title?: string }) {
  const plainText = typeof children === 'string' || typeof children === 'number'
  const [preview, setPreview] = useState<{ left: number; top: number; transform?: string } | null>(null)
  const fullText = title || (plainText ? String(children) : '')
  return <td className={cx('px-4 py-3 align-middle text-[13px] text-ink', className)} title={plainText ? undefined : title}>
    {plainText ? <span className="crawler-cell-text"
      onMouseEnter={(event) => {
        const element = event.currentTarget
        if (element.scrollWidth <= element.clientWidth) return
        const rect = element.getBoundingClientRect()
        const above = rect.top > window.innerHeight / 2
        setPreview({
          left: Math.max(8, Math.min(rect.left, window.innerWidth - 488)),
          top: above ? rect.top - 8 : rect.bottom + 8,
          transform: above ? 'translateY(-100%)' : 'none',
        })
      }}
      onMouseLeave={() => setPreview(null)}
    >{children}</span> : children}
    {preview && fullText && createPortal(
      <div className="crawler-cell-preview" role="tooltip" style={preview}>{fullText}</div>,
      document.body,
    )}
  </td>
}
