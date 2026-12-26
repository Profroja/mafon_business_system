import Swal, { type SweetAlertIcon } from 'sweetalert2'
import i18n from '@/i18n'

/**
 * All app messages pop up as SweetAlert2 dialogs, styled to match the app (see .mafon-swal in index.css).
 * `toast` keeps the old call shape (toast.success('…')) so pages didn't need rewriting.
 */
const t = (k: string) => i18n.t(k)

export type Tone = 'primary' | 'danger' | 'success'

const base = Swal.mixin({
  buttonsStyling: false,
  reverseButtons: true, // Cancel on the left, the action on the right
  returnFocus: false,
  customClass: {
    popup: 'mafon-swal',
    confirmButton: 'swal-btn swal-btn-primary',
    cancelButton: 'swal-btn swal-btn-secondary',
  },
})

// A message raised while a confirmation is still working (spinner showing) waits until that popup closes,
// otherwise it would replace the confirmation mid-way.
let queued: (() => void) | null = null
export function flushQueued() {
  const q = queued
  queued = null
  q?.()
}

type Opts = { description?: string; /** shown as a bullet list (e.g. what to fix in a form) */ list?: string[] }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function fire(icon: SweetAlertIcon, title: string, opts?: Opts) {
  const show = () =>
    void base.fire({
      icon,
      title,
      ...(opts?.list?.length ? { html: `<ul class="swal-list">${opts.list.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` } : { text: opts?.description }),
      confirmButtonText: t('common.ok'),
      // successes and info close by themselves; errors and warnings wait for OK
      ...(icon === 'success' || icon === 'info' ? { timer: 2200 } : {}),
    })
  if (Swal.isVisible() && Swal.isLoading()) queued = show
  else show()
}

type Notify = ((title: string, opts?: Opts) => void) & {
  success: (title: string, opts?: Opts) => void
  error: (title: string, opts?: Opts) => void
  warning: (title: string, opts?: Opts) => void
  info: (title: string, opts?: Opts) => void
}

export const toast: Notify = Object.assign((title: string, opts?: Opts) => fire('info', title, opts), {
  success: (title: string, opts?: Opts) => fire('success', title, opts),
  error: (title: string, opts?: Opts) => fire('error', title, opts),
  warning: (title: string, opts?: Opts) => fire('warning', title, opts),
  info: (title: string, opts?: Opts) => fire('info', title, opts),
})

/** Notice popup with a single OK button. */
export async function infoAlert(o: { title: string; text: string }) {
  await base.fire({
    icon: 'info',
    title: o.title,
    text: o.text,
    confirmButtonText: t('common.ok'),
    customClass: { popup: 'mafon-swal', confirmButton: 'swal-btn swal-btn-primary' },
  })
  flushQueued()
}

/**
 * Question popup. `action` runs while the popup shows a spinner; if it throws, the message from
 * `describeError` appears inside the popup and it stays open. Resolves true when the action succeeded.
 */

export async function confirmAlert(o: {
  title: string
  text?: string
  /** label/value lines shown under the text (plain text; escaped) */
  rows?: [string, string][]
  confirmLabel?: string
  tone?: Tone
  action?: () => unknown
  describeError?: (e: unknown) => string
}): Promise<boolean> {
  const res = await base.fire({
    icon: o.tone === 'danger' ? 'warning' : 'question',
    title: o.title,
    ...(o.rows
      ? {
          html: (o.text ? `<p class="swal-rows-text">${esc(o.text)}</p>` : '') + `<dl class="swal-rows">${o.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`,
        }
      : { text: o.text }),
    showCancelButton: true,
    confirmButtonText: o.confirmLabel ?? t('common.confirm'),
    cancelButtonText: t('common.cancel'),
    customClass: {
      popup: 'mafon-swal',
      confirmButton: `swal-btn swal-btn-${o.tone ?? 'primary'}`,
      cancelButton: 'swal-btn swal-btn-secondary',
    },
    showLoaderOnConfirm: !!o.action,
    allowOutsideClick: () => !Swal.isLoading(),
    allowEscapeKey: () => !Swal.isLoading(),
    preConfirm: o.action
      ? async () => {
          try {
            await o.action!()
            return true
          } catch (e) {
            Swal.showValidationMessage(o.describeError ? o.describeError(e) : t('errors.generic'))
            return false
          }
        }
      : undefined,
  })
  flushQueued()
  return res.isConfirmed
}
