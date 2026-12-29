import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import Swal from 'sweetalert2'
import { errorMessage } from '@/lib/errors'
import { confirmAlert, type Tone } from '@/lib/alert'

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', h)
      document.body.style.overflow = ''
    }
  }, [open, onClose])
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
  centered = false,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** stay in the middle of the screen on phones too (instead of sliding up from the bottom) */
  centered?: boolean
}) {
  useEscape(open, onClose)
  if (!open) return null
  return createPortal(
    <div className={cn('fixed inset-0 z-50 flex justify-center', centered ? 'items-center p-3 sm:p-4' : 'items-end p-0 sm:items-center sm:p-4')}>
      <div className="animate-fade-in absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'animate-pop-in relative flex max-h-[92vh] w-full flex-col bg-white shadow-[var(--shadow-pop)] sm:rounded-2xl',
          centered ? 'rounded-2xl' : 'rounded-t-2xl',
          size === 'sm' ? 'sm:max-w-md' : size === 'md' ? 'sm:max-w-xl' : size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-5xl',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="-mr-2 grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-slate-50/60 px-4 py-3 sm:rounded-b-2xl sm:px-6 sm:py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Confirmation question, shown as a SweetAlert2 popup while `open` is true.
 * `onConfirm` may return a promise: the popup shows a spinner, and if it fails the error appears in the popup.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  tone = 'primary',
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void | Promise<unknown>
  title: string
  message: string
  confirmLabel?: string
  tone?: Tone
}) {
  const latest = useRef({ onClose, onConfirm, title, message, confirmLabel, tone })
  latest.current = { onClose, onConfirm, title, message, confirmLabel, tone }
  useEffect(() => {
    if (!open) return
    let settled = false
    let cancelled = false
    const p = latest.current
    void confirmAlert({ title: p.title, text: p.message, confirmLabel: p.confirmLabel, tone: p.tone, action: () => latest.current.onConfirm(), describeError: errorMessage }).then(() => {
      settled = true
      if (!cancelled) latest.current.onClose()
    })
    // closed from outside (the page unmounts, or React re-runs the effect in development): drop this popup quietly
    return () => {
      cancelled = true
      if (!settled && Swal.isVisible()) Swal.close()
    }
  }, [open])
  return null
}

export function Drawer({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEscape(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="animate-fade-in absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="animate-fade-in absolute top-1/2 left-1/2 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl bg-white shadow-[var(--shadow-pop)]">
        <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="-mr-2 grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-3.5">{footer}</div>}
      </aside>
    </div>,
    document.body,
  )
}
