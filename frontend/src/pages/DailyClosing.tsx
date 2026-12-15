import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { BadgeCheck, Send } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Badge, Button, Card, CardHeader, PageHeader, type Tone } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/overlays'
import { NoBranchesYet, PaymentLabel, expensePurpose, useLookups } from '@/components/domain'
import { toastError } from '@/lib/errors'
import { useData } from '@/store/data'
import { abilities, useCurrentUser, useScopeBranch } from '@/store/session'
import { dayMoney, weekDays, type DayMoney } from '@/lib/money'
import type { DailyClosing as Closing } from '@/data/types'
import { ExportMenu } from '@/components/ExportMenu'
import { moneySummary } from '@/lib/moneyReports'
import { sumMoney } from '@/lib/money'
import type { ReportDoc } from '@/lib/report'
import { fmtDate, fmtDateTime, isoDay, num, tzs } from '@/lib/utils'

type State = 'open' | 'submitted' | 'verified'
const stateTone: Record<State, Tone> = { open: 'orange', submitted: 'blue', verified: 'green' }

function shiftDay(day: string, n: number) {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + n)
  return isoDay(d)
}

type Row = { day: string; b: string; m: DayMoney; c?: Closing }

/** One table of each branch's days. The branch closes a day and the accountant reviews it, each with one button and a confirmation popup. */
export default function DailyClosing({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const branches = useData((s) => s.branches)
  const closings = useData((s) => s.closings)
  const submitClosing = useData((s) => s.submitClosing)
  const verifyClosing = useData((s) => s.verifyClosing)

  const [pending, setPending] = useState<{ row: Row; action: 'submit' | 'verify' } | null>(null)
  const canSubmit = abilities.submitClosing(user.role)
  const canVerify = abilities.verifyClosing(user.role)
  const today = isoDay(new Date())
  // This week (Monday to today) unless the user picks other dates
  const [from, setFrom] = useState(() => weekDays(0)[0])
  const [to, setTo] = useState(today)

  const rows = useMemo(() => {
    const out: Row[] = []
    const bs = scope ? [scope] : branches.map((b) => b.id)
    const last = to && to < today ? to : today
    const first = from || last
    // Newest day first; at most a year of days so a wide range stays quick
    for (let d = last, n = 0; d >= first && n < 366; d = shiftDay(d, -1), n++) {
      for (const b of bs) {
        const opened = branches.find((x) => x.id === b)?.openedAt
        if (opened && d < opened.slice(0, 10)) continue // no rows before the branch opened
        const c = closings.find((c) => c.branchId === b && c.day === d)
        out.push({ day: d, b, m: dayMoney(sales, expenses, d, b), c })
      }
    }
    return out
  }, [scope, branches, sales, expenses, closings, today, from, to])

  const showBranch = !scope
  const showActions = canSubmit || canVerify

  const startClose = (row: Row) => {
    // Expenses waiting for approval are not counted, so the day cannot close until they are decided
    const waiting = expenses.filter((e) => e.status === 'pending' && e.branchId === row.b && isoDay(new Date(e.date)) === row.day)
    if (waiting.length) {
      toast.warning(t('closing.pendingExpenses', { count: waiting.length, amount: tzs(waiting.reduce((a, e) => a + e.amount, 0)) }))
      return
    }
    setPending({ row, action: 'submit' })
  }

  if (!branches.length) return <NoBranchesYet />

  const buildDoc = (): ReportDoc => {
    const where = scope ? (L.branch(scope)?.name ?? '') : t('common.allBranches')
    const period = `${fmtDate(`${from || today}T12:00:00`)} – ${fmtDate(`${to || today}T12:00:00`)}`
    const tot = sumMoney(rows.map((r) => r.m))
    return {
      file: `mafon-daily-closing-${from || today}-${to || today}`,
      title: t('report.closingTitle'),
      subtitle: `${where} · ${period}`,
      meta: [
        { label: t('report.branch'), value: where },
        { label: t('report.period'), value: period },
      ],
      summary: moneySummary(t, tot),
      sections: [
        {
          title: t('closing.history'),
          tables: [
            {
              headers: [
                t('common.date'),
                ...(showBranch ? [t('common.branch')] : []),
                t('closing.totalSales'),
                t('nav.expenses'),
                t('closing.totalRemaining'),
                t('cashflow.bank'),
                t('cashflow.lipaNamba'),
                t('closing.cashOnHand'),
                t('common.status'),
                t('report.closedBy'),
              ],
              align: ['l', ...(showBranch ? ['l' as const] : []), 'r', 'r', 'r', 'r', 'r', 'r', 'l', 'l'],
              rows: rows.map((r) => {
                const st: State = r.c?.status ?? 'open'
                const by = r.c ? [L.user(r.c.submittedBy)?.name, r.c.verifiedBy && L.user(r.c.verifiedBy)?.name].filter(Boolean).join(' / ') : '—'
                return [
                  fmtDate(`${r.day}T12:00:00`, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
                  ...(showBranch ? [L.branch(r.b)?.name ?? ''] : []),
                  r.m.total,
                  r.m.expenseTotal,
                  r.m.total - r.m.expenseTotal,
                  r.m.bank,
                  r.m.lipaNamba,
                  r.m.cashOnHand < 0 ? { v: r.m.cashOnHand, tone: 'red' as const } : r.m.cashOnHand,
                  st === 'verified' ? { v: t(`closing.state.${st}`), tone: 'green' as const } : st === 'open' ? { v: t(`closing.state.${st}`), tone: 'orange' as const } : t(`closing.state.${st}`),
                  by,
                ]
              }),
              foot: [t('common.total'), ...(showBranch ? [''] : []), tot.total, tot.expenseTotal, tot.total - tot.expenseTotal, tot.bank, tot.lipaNamba, tot.cashOnHand, '', ''],
              empty: t('closing.noDays'),
            },
          ],
        },
      ],
    }
  }

  return (
    <div className="space-y-6">
      {!embedded && <PageHeader title={t('closing.title')} subtitle={t('closing.subtitle')} />}

      <Card>
        <CardHeader
          className="flex-wrap"
          title={t('closing.history')}
          subtitle={`${scope ? L.branch(scope)?.name : t('common.allBranches')} · ${fmtDate(`${from || today}T12:00:00`)} – ${fmtDate(`${to || today}T12:00:00`)}`}
          action={
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <label className="flex items-center gap-1.5">
                {t('common.from')}
                <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="input h-9 w-auto" />
              </label>
              <label className="flex items-center gap-1.5">
                {t('common.to')}
                <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="input h-9 w-auto" />
              </label>
              <ExportMenu size="sm" build={buildDoc} />
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-line bg-slate-50/70 text-left text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">
                <SnTh />
                <th className="px-5 py-2.5">{t('common.date')}</th>
                {showBranch && <th className="px-3 py-2.5">{t('common.branch')}</th>}
                <th className="hidden px-3 py-2.5 text-right sm:table-cell">{t('closing.totalSales')}</th>
                <th className="hidden px-3 py-2.5 text-right md:table-cell">{t('nav.expenses')}</th>
                <th className="hidden px-3 py-2.5 text-right lg:table-cell">{t('cashflow.bank')}</th>
                <th className="hidden px-3 py-2.5 text-right lg:table-cell">{t('cashflow.lipaNamba')}</th>
                <th className="px-3 py-2.5 text-right">{t('closing.cashOnHand')}</th>
                <th className="px-3 py-2.5">{t('common.status')}</th>
                {showActions && <th className="px-5 py-2.5 text-right">{t('common.actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-5 py-8 text-center text-slate-500">
                    {t('closing.noDays')}
                  </td>
                </tr>
              )}
              {rows.map((r, i) => {
                const st: State = r.c?.status ?? 'open'
                const who =
                  r.c &&
                  (r.c.verifiedBy
                    ? t('closing.verifiedBy', { name: L.user(r.c.verifiedBy)?.name, time: fmtDateTime(r.c.verifiedAt!) })
                    : t('closing.submittedBy', { name: L.user(r.c.submittedBy)?.name, time: fmtDateTime(r.c.submittedAt) }))
                return (
                  <tr key={`${r.day}-${r.b}`}>
                    <SnTd n={i + 1} className="py-2.5" />
                    <td className="px-5 py-2.5 whitespace-nowrap text-slate-800">{fmtDate(`${r.day}T12:00:00`, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                    {showBranch && <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">{L.branch(r.b)?.name}</td>}
                    <td className="tabular hidden px-3 py-2.5 text-right font-medium whitespace-nowrap text-slate-900 sm:table-cell">{num(r.m.total)}</td>
                    <td className="tabular hidden px-3 py-2.5 text-right text-red-600 md:table-cell">{r.m.expenseTotal ? `−${num(r.m.expenseTotal)}` : '—'}</td>
                    <td className="tabular hidden px-3 py-2.5 text-right text-slate-600 lg:table-cell">{num(r.m.bank)}</td>
                    <td className="tabular hidden px-3 py-2.5 text-right text-slate-600 lg:table-cell">{num(r.m.lipaNamba)}</td>
                    <td className="tabular px-3 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{num(r.m.cashOnHand)}</td>
                    <td className="px-3 py-2.5" title={who || undefined}>
                      <Badge tone={stateTone[st]}>{t(`closing.state.${st}`)}</Badge>
                    </td>
                    {showActions && (
                      <td className="px-5 py-2 text-right whitespace-nowrap">
                        {canSubmit && st === 'open' && (
                          <Button size="sm" icon={Send} onClick={() => startClose(r)}>
                            {t('closing.submit')}
                          </Button>
                        )}
                        {canVerify && st === 'submitted' && (
                          <Button size="sm" variant="success" icon={BadgeCheck} onClick={() => setPending({ row: r, action: 'verify' })}>
                            {t('closing.verify')}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {pending?.action === 'verify' && (
        <ReviewModal
          row={pending.row}
          onClose={() => setPending(null)}
          onConfirm={async () => {
            await verifyClosing(pending.row.c!.id)
            toast.success(t('closing.verified'))
          }}
        />
      )}

      {pending?.action === 'submit' && (
        <ConfirmDialog
          open
          onClose={() => setPending(null)}
          title={t('closing.submitTitle')}
          message={t('closing.submitText', {
            branch: L.branch(pending.row.b)?.name,
            day: fmtDate(`${pending.row.day}T12:00:00`),
            total: tzs(pending.row.m.total),
            cash: tzs(pending.row.m.cashOnHand),
          })}
          confirmLabel={t('closing.submit')}
          onConfirm={async () => {
            await submitClosing({ branchId: pending.row.b, day: pending.row.day, remarks: '' })
            toast.success(t('closing.submitted'))
          }}
        />
      )}
    </div>
  )
}

/** The accountant's review: everything that happened to the day's money, down to the cash that should be in hand. */
function ReviewModal({ row, onClose, onConfirm }: { row: Row; onClose: () => void; onConfirm: () => Promise<void> }) {
  const { t } = useTranslation()
  const L = useLookups()
  const [busy, setBusy] = useState(false)
  const c = row.c!
  const lines = row.m.sales.flatMap((s) => s.items.map((it) => ({ s, it })))
  const discount = row.m.sales.reduce((a, s) => a + s.discount, 0)
  // Figures saved when the branch closed the day. What remains after expenses is held as cash, in the bank and on Lipa Namba.
  const remaining = c.total - c.expenseTotal
  const held = [
    { label: t('closing.cashInHand'), v: c.cashOnHand },
    { label: t('cashflow.bank'), v: c.bank },
    { label: t('cashflow.lipaNamba'), v: c.lipaNamba },
  ]
  const th = 'px-3 py-2 text-left text-[11px] font-semibold tracking-wide text-slate-500 uppercase'

  const confirm = async () => {
    setBusy(true)
    try {
      await onConfirm()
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
      onClose={onClose}
      size="lg"
      title={t('closing.reviewTitle', { branch: L.branch(row.b)?.name, day: fmtDate(`${row.day}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) })}
      subtitle={t('closing.submittedBy', { name: L.user(c.submittedBy)?.name, time: fmtDateTime(c.submittedAt) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="success" icon={BadgeCheck} loading={busy} onClick={confirm}>
            {t('closing.verify')}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">{t('closing.salesOfDay', { count: row.m.sales.length })}</h3>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className={th}>{t('table.serial')}</th>
                  <th className={th}>{t('closing.particular')}</th>
                  <th className={`${th} text-right`}>{t('closing.qty')}</th>
                  <th className={`${th} hidden text-right sm:table-cell`}>{t('closing.unitPrice')}</th>
                  <th className={`${th} text-right`}>{t('closing.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                      {t('closing.noSales')}
                    </td>
                  </tr>
                )}
                {lines.map(({ s, it }, i) => (
                  <tr key={`${s.id}-${i}`}>
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{L.product(it.productId)?.name ?? '—'}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        {s.receiptNo} · <PaymentLabel method={s.paymentMethod} />
                      </div>
                    </td>
                    <td className="tabular px-3 py-2 text-right">{num(it.qty)}</td>
                    <td className="tabular hidden px-3 py-2 text-right text-slate-600 sm:table-cell">{num(it.price)}</td>
                    <td className="tabular px-3 py-2 text-right font-medium text-slate-900">{num(it.qty * it.price)}</td>
                  </tr>
                ))}
                {discount > 0 && (
                  <tr>
                    <td />
                    <td colSpan={2} className="px-3 py-2 text-slate-600 sm:hidden">
                      {t('closing.discount')}
                    </td>
                    <td colSpan={3} className="px-3 py-2 text-slate-600 max-sm:hidden">
                      {t('closing.discount')}
                    </td>
                    <td className="tabular px-3 py-2 text-right text-red-600">−{num(discount)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-slate-50/70 font-semibold">
                  <td colSpan={3} className="px-3 py-2 text-slate-800 sm:hidden">
                    {t('closing.totalSales')}
                  </td>
                  <td colSpan={4} className="px-3 py-2 text-slate-800 max-sm:hidden">
                    {t('closing.totalSales')}
                  </td>
                  <td className="tabular px-3 py-2 text-right text-slate-900">{num(row.m.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">{t('nav.expenses')}</h3>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className={th}>{t('table.serial')}</th>
                  <th className={th}>{t('closing.purpose')}</th>
                  <th className={`${th} text-right`}>{t('closing.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {row.m.expenses.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-3 py-4 text-center text-slate-500">
                      {t('closing.noExpenses')}
                    </td>
                  </tr>
                )}
                {row.m.expenses.map((e, i) => (
                  <tr key={e.id}>
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{expensePurpose(e, t)}</div>
                      <div className="text-xs text-slate-500">
                        {e.code}
                        {e.payee ? ` · ${e.payee}` : ''}
                      </div>
                    </td>
                    <td className="tabular px-3 py-2 text-right font-medium text-red-600">{num(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-slate-50/70 font-semibold">
                  <td colSpan={2} className="px-3 py-2 text-slate-800">
                    {t('closing.totalExpenses')}
                  </td>
                  <td className="tabular px-3 py-2 text-right text-red-600">{num(row.m.expenseTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-slate-50/60 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t('closing.summary')}</h3>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('closing.totalSales')}</dt>
              <dd className="tabular font-medium text-slate-900">{num(c.total)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">
                <span className="mr-1 text-slate-400">−</span>
                {t('nav.expenses')}
              </dt>
              <dd className="tabular font-medium text-red-600">{num(c.expenseTotal)}</dd>
            </div>
            <div className="mt-2 flex justify-between gap-4 border-t border-line pt-2.5 text-base font-semibold">
              <dt className="text-slate-900">= {t('closing.totalRemaining')}</dt>
              <dd className="tabular text-emerald-700">{tzs(remaining)}</dd>
            </div>
            <p className="pt-2 text-xs font-medium tracking-wide text-slate-500 uppercase">{t('closing.heldAs')}</p>
            {held.map((x) => (
              <div key={x.label} className="flex justify-between gap-4 pl-3">
                <dt className="text-slate-600">{x.label}</dt>
                <dd className="tabular font-medium text-slate-900">{num(x.v)}</dd>
              </div>
            ))}
          </dl>
          {c.remarks && <p className="mt-3 border-t border-line pt-3 text-sm text-slate-600">{c.remarks}</p>}
        </section>
      </div>
    </Modal>
  )
}
