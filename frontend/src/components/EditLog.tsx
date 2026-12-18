import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { History } from 'lucide-react'
import { Button, Field, Textarea } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { Panel, pt } from '@/components/ui/Panel'
import { useLookups } from '@/components/domain'
import { toastError } from '@/lib/errors'
import { cn, fmtDate, fmtDateTime, num, tzs } from '@/lib/utils'
import type { EditLog } from '@/data/types'

type Lookups = ReturnType<typeof useLookups>
/** the server sends the stored copies with camelCase keys, like every other field */
type Line = { productId: string; qty: number; price: number }

/** The reason box every edit and delete asks for */
export function ReasonField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const { t } = useTranslation()
  return (
    <Field label={t('edits.reason')} required hint={error ? undefined : t('edits.reasonHint')} error={error}>
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('edits.reasonPh')} maxLength={500} className="min-h-[70px]" />
    </Field>
  )
}

export const reasonOk = (r: string) => r.trim().replace(/\s+/g, ' ').length >= 3

/** Popup asking for the reason before deleting a sale or an expense */
export function ReasonDialog({
  title,
  message,
  note,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string
  message: string
  note?: string
  confirmLabel: string
  onClose: () => void
  onConfirm: (reason: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (!reasonOk(reason)) return setError(t('edits.reasonRequired'))
    setBusy(true)
    try {
      await onConfirm(reason.trim())
      onClose()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      centered
      size="sm"
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={go}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">{message}</p>
      {note && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{note}</p>}
      <div className="mt-4">
        <ReasonField
          value={reason}
          onChange={(v) => {
            setReason(v)
            setError('')
          }}
          error={error}
        />
      </div>
    </Modal>
  )
}

/** What changed, in plain words (one line each) */
export function describeChanges(log: EditLog, t: TFunction, L: Lookups): string[] {
  const b = log.before as Record<string, unknown>
  const a = log.after as Record<string, unknown>
  const pname = (id: string) => L.product(id)?.name ?? '—'
  if (log.action === 'delete') {
    return log.kind === 'sale'
      ? [t('edits.ch.deletedSale', { total: tzs(Number(b.total ?? 0)) })]
      : [t('edits.ch.deletedExpense', { purpose: String(b.purpose ?? ''), amount: tzs(Number(b.amount ?? 0)) })]
  }
  const out: string[] = []
  const diff = (key: string, label: string, fmt: (v: unknown) => string = (v) => String(v ?? '—')) => {
    if (JSON.stringify(b[key] ?? null) !== JSON.stringify(a[key] ?? null)) out.push(t(`edits.ch.${label}`, { from: fmt(b[key]), to: fmt(a[key]) }))
  }
  if (log.kind === 'sale') {
    const before = (b.items as Line[]) ?? []
    const after = (a.items as Line[]) ?? []
    for (const x of after) {
      const y = before.find((i) => i.productId === x.productId)
      if (!y) out.push(t('edits.ch.added', { product: pname(x.productId), qty: num(x.qty), price: num(x.price) }))
      else {
        if (y.qty !== x.qty) out.push(t('edits.ch.qty', { product: pname(x.productId), from: num(y.qty), to: num(x.qty) }))
        if (y.price !== x.price) out.push(t('edits.ch.price', { product: pname(x.productId), from: num(y.price), to: num(x.price) }))
      }
    }
    for (const y of before) if (!after.some((x) => x.productId === y.productId)) out.push(t('edits.ch.removed', { product: pname(y.productId), qty: num(y.qty) }))
    diff('discount', 'discount', (v) => num(Number(v ?? 0)))
    diff('paymentMethod', 'payment', (v) => t(`payment.${v}`))
    diff('customerId', 'customer', (v) => (v ? (L.customer(String(v))?.name ?? '—') : t('sales.walkIn')))
    diff('total', 'total', (v) => num(Number(v ?? 0)))
  } else {
    diff('purpose', 'purpose')
    diff('amount', 'amount', (v) => num(Number(v ?? 0)))
    diff('payee', 'payee', (v) => String(v || '—'))
    if (b.paidFrom && a.paidFrom) diff('paidFrom', 'paidFrom', (v) => t(v === 'safe' ? 'expenses.fromSafe' : 'expenses.fromCash'))
    if (fmtDate(String(b.date)) !== fmtDate(String(a.date))) out.push(t('edits.ch.date', { from: fmtDate(String(b.date)), to: fmtDate(String(a.date)) }))
    if ((b.note ?? '') !== (a.note ?? '')) out.push(t('edits.ch.note'))
    if (!b.hasReceipt && a.hasReceipt) out.push(t('edits.ch.receipt'))
  }
  return out
}

function ActionPill({ action }: { action: EditLog['action'] }) {
  const { t } = useTranslation()
  return (
    <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap', action === 'delete' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800')}>
      {t(action === 'delete' ? 'edits.actionDelete' : 'edits.actionEdit')}
    </span>
  )
}

/** The changes made to one sale or expense, for its details view */
export function EditHistory({ logs }: { logs: EditLog[] }) {
  const { t } = useTranslation()
  const L = useLookups()
  if (!logs.length) return null
  return (
    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/40">
      <p className="flex items-center gap-2 border-b border-amber-200 px-4 py-2.5 text-[13px] font-semibold text-amber-900">
        <History className="size-4" /> {t('edits.history')}
      </p>
      <ul className="divide-y divide-amber-100">
        {logs.map((l) => (
          <li key={l.id} className="px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <ActionPill action={l.action} />
              <span className="text-slate-500">
                {fmtDateTime(l.createdAt)} · {L.user(l.by)?.name ?? '—'}
              </span>
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-slate-700">
              {describeChanges(l, t, L).map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
            <p className="mt-1.5 text-slate-900">
              <span className="font-semibold">{t('edits.reason')}:</span> {l.reason}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Every edit and delete of sales or expenses in the chosen dates, with the reasons (for managers and auditors) */
export function EditLogPanel({ logs, title, showBranch }: { logs: EditLog[]; title: string; showBranch: boolean }) {
  const { t } = useTranslation()
  const L = useLookups()
  return (
    <Panel tone="orange" icon={History} title={title} subtitle={t('edits.logSub')}>
      <div className="overflow-x-auto">
        <table className={pt.table}>
          <thead>
            <tr className={pt.head}>
              <th className={cn(pt.th, pt.sn)}>S/N</th>
              <th className={pt.th}>{t('common.date')}</th>
              <th className={pt.th}>{t('edits.number')}</th>
              {showBranch && <th className={pt.th}>{t('common.branch')}</th>}
              <th className={pt.th}>{t('common.status')}</th>
              <th className={pt.th}>{t('edits.changes')}</th>
              <th className={pt.th}>{t('edits.reason')}</th>
              <th className={pt.th}>{t('edits.by')}</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 && (
              <tr>
                <td colSpan={showBranch ? 8 : 7} className="px-5 py-8 text-center text-slate-500">
                  {t('edits.noLogs')}
                </td>
              </tr>
            )}
            {logs.map((l, i) => (
              <tr key={l.id} className={pt.row}>
                <td className={cn(pt.td, pt.sn, 'text-slate-400')}>{i + 1}</td>
                <td className={cn(pt.td, 'whitespace-nowrap text-slate-700')}>{fmtDateTime(l.createdAt)}</td>
                <td className={cn(pt.td, 'font-medium whitespace-nowrap text-slate-900')}>{l.code}</td>
                {showBranch && <td className={cn(pt.td, 'text-slate-700')}>{L.branch(l.branchId)?.name}</td>}
                <td className={pt.td}>
                  <ActionPill action={l.action} />
                </td>
                <td className={cn(pt.td, 'min-w-56 text-slate-700')}>
                  {describeChanges(l, t, L).map((c, j) => (
                    <p key={j}>{c}</p>
                  ))}
                </td>
                <td className={cn(pt.td, 'min-w-40 text-slate-900')}>{l.reason}</td>
                <td className={cn(pt.td, 'whitespace-nowrap text-slate-700')}>{L.user(l.by)?.name ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
