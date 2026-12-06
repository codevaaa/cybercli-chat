import { useEffect, useRef, type ReactNode } from 'react'
import { CONFIRM_SPECS, type ConfirmId } from './confirmSpecs'
export function Dialog({ title, onClose, children, wide, role = 'dialog' }: { title: string; onClose(): void; children: ReactNode; wide?: boolean; role?: 'dialog' | 'alertdialog' }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus], input, textarea, select, button')
    first?.focus()
    return () => previous?.focus?.()
  }, [])
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
    if (e.key !== 'Tab' || !ref.current) return
    const items = [...ref.current.querySelectorAll<HTMLElement>('input, textarea, select, button, [tabindex="0"]')].filter((el) => !el.hasAttribute('disabled'))
    if (!items.length) return
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  return (
    <div className="cx-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} className={`cx-modal${wide ? ' wide' : ''}`} role={role} aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
        <h2 className="cx-modal-title">{title}</h2>
        {children}
      </div>
    </div>
  )
}
export function ConfirmDialog({ id, onConfirm, onCancel, extra, busy }: { id: ConfirmId; onConfirm(): void; onCancel(): void; extra?: ReactNode; busy?: boolean }) {
  const spec = CONFIRM_SPECS[id]
  return (
    <Dialog title={spec.title} onClose={onCancel} role="alertdialog">
      <p className="cx-modal-body">{spec.body}</p>
      {extra}
      <div className="cx-actions cx-modal-actions">
        <button type="button" className="cx-button" data-autofocus onClick={onCancel}>{spec.cancelLabel}</button>
        <button type="button" className={`cx-button ${spec.danger ? 'danger' : 'primary'}`} disabled={busy} onClick={onConfirm}>{spec.confirmLabel}</button>
      </div>
    </Dialog>
  )
}
