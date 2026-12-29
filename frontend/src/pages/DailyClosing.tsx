import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh, TwoLine } from '@/components/ui/DataTable'
import { BadgeCheck, ClipboardCheck, Eye, Gavel, Landmark, Send, Split, Vault, XCircle } from 'lucide-react'
import { toast } from '@/lib/alert'
import { AmountInput, Badge, Button, Card, CardHeader, Field, Input, PageHeader, type Tone } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { Panel, pt } from '@/components/ui/Panel'
import { AttachmentLink, AttachmentPicker, type Attachment } from '@/components/AttachmentPicker'
import { NoBranchesYet, PaymentLabel, expensePurpose, useLookups, PaidFromPill } from '@/components/domain'
import { toastError } from '@/lib/errors'
import { isWorkshopSale, useData } from '@/store/data'
import { abilities, useCurrentUser, useScopeBranch, granted } from '@/store/session'
import { dayMoney, weekDays, type DayMoney } from '@/lib/money'
import type { DailyClosing as Closing } from '@/data/types'
import { ExportMenu } from '@/components/ExportMenu'
import { useReceiptViewer } from '@/components/ReceiptViewer'
import { moneySummary } from '@/lib/moneyReports'
import { sumMoney } from '@/lib/money'
import type { ReportDoc } from '@/lib/report'
import { cn, fmtDate, fmtDateTime, isoDay, num, saleParts, tzs, qtyText } from '@/lib/utils'

// 'quiet': a past day with no sales and no expenses — nothing to close
type State = 'open' | 'submitted' | 'verified' | 'rejected' | 'resolved' | 'quiet'
const stateTone: Record<State, Tone> = { open: 'orange', submitted: 'blue', verified: 'green', rejected: 'red', resolved: 'violet', quiet: 'neutral' }

function shiftDay(day: string, n: number) {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + n)
  return isoDay(d)
}

type Row = { day: string; b: string; m: DayMoney; c?: Closing; quiet: boolean }

/** One table of each branch's days. The branch closes a day and the accountant reviews it, each with one button and a confirmation popup. */
/** On the dashboard, `range` (the dashboard's date filter) replaces the table's own From/To boxes. */
export default function DailyClosing({ embedded = false, range }: { embedded?: boolean; range?: { from: string; to: string } }) {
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
  const rejectClosing = useData((s) => s.rejectClosing)
  const resolveClosing = useData((s) => s.resolveClosing)

  const [pending, setPending] = useState<{ row: Row; action: 'submit' | 'verify' | 'view' | 'resolve' } | null>(null)
  const [slipBtn, slipViewer] = useReceiptViewer()
  const canSubmit = abilities.submitClosing(user.role) || granted(user, 'closing')
  const canVerify = abilities.verifyClosing(user.role)
  const today = isoDay(new Date())
  // This week (Monday to today) unless the user picks other dates
  const [fromPick, setFrom] = useState(() => weekDays(0)[0])
  const [toPick, setTo] = useState(today)
  const from = range?.from ?? fromPick
  const to = range ? (range.to > today ? today : range.to) : toPick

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
        const m = dayMoney(sales, expenses, d, b)
        const quiet = !c && d < today && m.total === 0 && !expenses.some((e) => e.branchId === b && isoDay(new Date(e.date)) === d)
        out.push({ day: d, b, m, c, quiet })
      }
    }
    return out
  }, [scope, branches, sales, expenses, closings, today, from, to])

  const showBranch = !scope
  // managers, supervisors, the accountant and the auditor open a closed day to see its sales, expenses and receipts
  const canView = user.role !== 'sales' && user.role !== 'storekeeper'
  const showActions = canSubmit || canVerify || canView || user.role === 'admin'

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
                t('money2.credit'),
                t('money2.debtCash'),
                t('closing.cashOnHand'),
                t('closing.keptInSafe'),
                t('closing.deposited'),
                t('common.status'),
                t('report.closedBy'),
              ],
              align: ['l', ...(showBranch ? ['l' as const] : []), 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'l', 'l'],
              rows: rows.map((r) => {
                const st: State = r.c?.status ?? (r.quiet ? 'quiet' : 'open')
                const by = r.c ? [r.c.autoClosed ? t('closing.bySystem') : L.user(r.c.submittedBy ?? '')?.name, r.c.verifiedBy && L.user(r.c.verifiedBy)?.name].filter(Boolean).join(' / ') : '—'
                return [
                  fmtDate(`${r.day}T12:00:00`, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
                  ...(showBranch ? [L.branch(r.b)?.name ?? ''] : []),
                  r.m.total,
                  r.m.expenseTotal,
                  r.m.total - r.m.expenseTotal,
                  r.m.bank,
                  r.m.lipaNamba,
                  r.m.credit,
                  r.m.debtCash,
                  r.m.cashOnHand < 0 ? { v: r.m.cashOnHand, tone: 'red' as const } : r.m.cashOnHand,
                  r.c ? r.c.keptInSafe : r.quiet ? '—' : t('closing.awaitClose'),
                  r.c ? (r.c.depositReference ? `${num(r.c.deposited)} · ${r.c.depositReference}` : r.c.deposited) : r.quiet ? '—' : t('closing.awaitClose'),
                  st === 'verified' ? { v: t(`closing.state.${st}`), tone: 'green' as const } : st === 'open' ? { v: t(`closing.state.${st}`), tone: 'orange' as const } : t(`closing.state.${st}`),
                  by,
                ]
              }),
              foot: [
                t('common.total'),
                ...(showBranch ? [''] : []),
                tot.total,
                tot.expenseTotal,
                tot.total - tot.expenseTotal,
                tot.bank,
                tot.lipaNamba,
                tot.credit,
                tot.debtCash,
                tot.cashOnHand,
                rows.reduce((a, r) => a + (r.c?.keptInSafe ?? 0), 0),
                rows.reduce((a, r) => a + (r.c?.deposited ?? 0), 0),
                '',
                '',
              ],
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

      <Frame
        embedded={embedded}
        title={t('closing.history')}
        subtitle={`${scope ? L.branch(scope)?.name : t('common.allBranches')} · ${fmtDate(`${from || today}T12:00:00`)} – ${fmtDate(`${to || today}T12:00:00`)}`}
        action={
          <div className={'flex flex-wrap items-center gap-2 text-sm text-white/85'}>
            {!range && (
              <>
                <label className="flex items-center gap-1.5">
                  {t('common.from')}
                  <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="input h-9 w-auto" />
                </label>
                <label className="flex items-center gap-1.5">
                  {t('common.to')}
                  <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="input h-9 w-auto" />
                </label>
              </>
            )}
            {!embedded && <ExportMenu size="sm" build={buildDoc} />}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={embedded ? pt.head : 'border-y border-line bg-slate-100/80 text-left text-[12px] font-semibold text-slate-700'}>
                <SnTh />
                <th className="px-3 py-2.5">{t('common.date')}</th>
                {showBranch && <th className="px-3 py-2.5">{t('common.branch')}</th>}
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('closing.totalSales')} />
                </th>
                <th className="px-3 py-2.5 text-right">{t('nav.expenses')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.bank')}</th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('cashflow.lipaNamba')} />
                </th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('money2.credit')} />
                </th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('money2.debtCash')} />
                </th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('closing.cashOnHand')} />
                </th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('closing.keptInSafe')} />
                </th>
                <th className="px-3 py-2.5 text-right">
                  <TwoLine text={t('closing.deposited')} />
                </th>
                <th className="px-3 py-2.5">{t('common.status')}</th>
                {showActions && <th className="px-5 py-2.5 text-right">{t('common.actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={14} className="px-5 py-8 text-center text-slate-500">
                    {t('closing.noDays')}
                  </td>
                </tr>
              )}
              {rows.map((r, i) => {
                const st: State = r.c?.status ?? (r.quiet ? 'quiet' : 'open')
                const who =
                  r.c &&
                  (r.c.verifiedBy
                    ? t('closing.verifiedBy', { name: L.user(r.c.verifiedBy)?.name, time: fmtDateTime(r.c.verifiedAt!) })
                    : t('closing.submittedBy', { name: r.c.autoClosed ? t('closing.bySystem') : L.user(r.c.submittedBy ?? '')?.name, time: fmtDateTime(r.c.submittedAt) }))
                return (
                  <tr key={`${r.day}-${r.b}`}>
                    <SnTd n={i + 1} className="py-2.5" />
                    <td className="px-3 py-2.5 text-slate-800">{fmtDate(`${r.day}T12:00:00`, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                    {showBranch && <td className="min-w-20 px-3 py-2.5 text-slate-600">{L.branch(r.b)?.name}</td>}
                    <td className="tabular px-3 py-2.5 text-right font-medium whitespace-nowrap text-slate-900">{num(r.m.total)}</td>
                    <td className="tabular px-3 py-2.5 text-right text-red-600">{r.m.expenseTotal ? `−${num(r.m.expenseTotal)}` : '—'}</td>
                    <td className="tabular px-3 py-2.5 text-right text-slate-600">{num(r.m.bank)}</td>
                    <td className="tabular px-3 py-2.5 text-right text-slate-600">{num(r.m.lipaNamba)}</td>
                    <td className="tabular px-3 py-2.5 text-right text-amber-700">{r.m.credit ? num(r.m.credit) : '—'}</td>
                    <td className="tabular px-3 py-2.5 text-right text-emerald-700">{r.m.debtCash ? `+${num(r.m.debtCash)}` : '—'}</td>
                    <td className="tabular px-3 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{num(r.m.cashOnHand)}</td>
                    <td className="tabular px-3 py-2.5 text-right whitespace-nowrap">
                      {r.c ? (
                        <span className={cn('font-medium', r.c.keptInSafe < 0 ? 'text-red-600' : 'text-amber-800')}>{num(r.c.keptInSafe)}</span>
                      ) : r.quiet ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <span className="text-xs whitespace-nowrap text-slate-400 italic">{t('closing.awaitClose')}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {r.c ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <span className="tabular font-medium text-sky-800">{num(r.c.deposited)}</span>
                          {r.c.deposited > 0 && slipBtn(r.c.depositSlipUrl, `${t('closing.viewSlip')} · ${L.branch(r.b)?.name} · ${fmtDate(`${r.day}T12:00:00`)}`, t('closing.slipShort'))}
                        </span>
                      ) : r.quiet ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <span className="text-xs whitespace-nowrap text-slate-400 italic">{t('closing.awaitClose')}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5" title={who || undefined}>
                      <Badge tone={stateTone[st]} className="max-w-28 whitespace-normal">
                        {t(`closing.state.${st}`)}
                      </Badge>
                      {r.c?.verifyNote && (
                        <p className="mt-1 max-w-48 truncate text-[11.5px] text-emerald-700" title={r.c.verifyNote}>
                          “{r.c.verifyNote}”
                        </p>
                      )}
                    </td>
                    {showActions && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {canSubmit && st === 'open' && (
                          <Button size="sm" icon={Send} onClick={() => startClose(r)}>
                            {t('closing.submit')}
                          </Button>
                        )}
                        {user.role === 'admin' && st === 'rejected' ? (
                          <Button size="sm" variant="danger" icon={Gavel} onClick={() => setPending({ row: r, action: 'resolve' })}>
                            {t('closing.settle')}
                          </Button>
                        ) : (r.c?.autoClosed ? user.role === 'admin' : canVerify) && st === 'submitted' ? (
                          <Button size="sm" variant="success" icon={BadgeCheck} title={t('closing.verify')} aria-label={t('closing.verify')} onClick={() => setPending({ row: r, action: 'verify' })}>
                            <span className="hidden 2xl:inline">{t('closing.verifyShort')}</span>
                          </Button>
                        ) : (
                          canView &&
                          r.c && (
                            <Button size="sm" variant="outline" icon={Eye} title={t('common.view')} aria-label={t('common.view')} onClick={() => setPending({ row: r, action: 'view' })}>
                              <span className="hidden 2xl:inline">{t('common.view')}</span>
                            </Button>
                          )
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Frame>

      {pending?.action === 'verify' && (
        <ReviewModal
          row={pending.row}
          onClose={() => setPending(null)}
          onConfirm={async (note) => {
            await verifyClosing(pending.row.c!.id, note)
            toast.success(t('closing.verified'))
          }}
          onReject={async (reason, evidence) => {
            await rejectClosing(pending.row.c!.id, reason, evidence)
            toast.success(t('closing.rejectedToast'))
          }}
        />
      )}
      {pending?.action === 'view' && <ReviewModal row={pending.row} onClose={() => setPending(null)} />}
      {pending?.action === 'resolve' && (
        <ReviewModal
          row={pending.row}
          onClose={() => setPending(null)}
          onResolve={async (note) => {
            await resolveClosing(pending.row.c!.id, note)
            toast.success(t('closing.resolvedToast'))
          }}
        />
      )}
      {slipViewer}

      {pending?.action === 'submit' && (
        <CloseDayModal
          row={pending.row}
          onClose={() => setPending(null)}
          onSubmit={async (cash) => {
            await submitClosing({ branchId: pending.row.b, day: pending.row.day, remarks: '', ...cash })
            toast.success(t('closing.submitted'))
          }}
        />
      )}
    </div>
  )
}

type CashChoice = 'safe' | 'bank' | 'split'

/** Close the day: the totals, and where the day's cash went — into the safe, to the bank (slip required) or both. */
function CloseDayModal({
  row,
  onClose,
  onSubmit,
}: {
  row: Row
  onClose: () => void
  onSubmit: (cash: { deposited: number; depositReference: string; depositSlipFile: string | null }) => Promise<void>
}) {
  const { t } = useTranslation()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const cash = Math.max(row.m.cashOnHand, 0)
  const [choice, setChoice] = useState<CashChoice>('safe')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<Attachment | null>(null)
  const [errors, setErrors] = useState<{ amount?: string; slip?: string }>({})
  const [busy, setBusy] = useState(false)
  const deposited = choice === 'safe' ? 0 : choice === 'bank' ? cash : Number(amount) || 0
  const kept = row.m.cashOnHand - deposited

  const submit = async () => {
    const e: typeof errors = {}
    if (choice === 'split' && (!(deposited > 0) || deposited > cash)) e.amount = deposited > cash ? t('closing.depositTooMuch') : t('validation.positive')
    if (deposited > 0 && !slip) e.slip = t('closing.slipRequired')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await onSubmit({ deposited, depositReference: deposited ? reference.trim() : '', depositSlipFile: deposited ? (slip?.url ?? null) : null })
      onClose()
    } catch (err) {
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  // how the day's sales were paid; only the cash part stays in the shop
  const byMethod = (m: string) =>
    row.m.sales
      .flatMap((s) => saleParts(s))
      .filter((p) => p.method === m)
      .reduce((a, p) => a + p.amount, 0)
  // workshop jobs are part of the day's sales; their cash joins the day's cash
  const products = useData((s) => s.products)
  const jobs = row.m.sales.filter((s) => isWorkshopSale(s, products))
  const workshop = {
    total: jobs.reduce((x, s) => x + s.total, 0),
    cash: jobs
      .flatMap((s) => saleParts(s))
      .filter((p) => p.method === 'cash')
      .reduce((x, p) => x + p.amount, 0),
  }
  const lipa = (['mpesa', 'tigopesa', 'airtel'] as const).map((m) => ({ m, v: byMethod(m) })).filter((x) => x.v > 0)
  const choices: { key: CashChoice; label: string; icon: typeof Vault }[] = [
    { key: 'safe', label: t('closing.toSafe'), icon: Vault },
    { key: 'bank', label: t('closing.toBank'), icon: Landmark },
    { key: 'split', label: t('closing.split'), icon: Split },
  ]

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('closing.submitTitle')}
      subtitle={`${L.branch(row.b)?.name} · ${fmtDate(`${row.day}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button icon={Send} loading={busy} onClick={submit}>
            {t('closing.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <dl className="space-y-1.5 rounded-xl border border-line bg-slate-50/60 p-4 text-sm">
            <p className="mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('closing.paidHow')}</p>
            <div className="flex justify-between gap-4 font-semibold">
              <dt className="text-slate-900">{t('payment.cash')}</dt>
              <dd className="tabular text-emerald-700">{num(row.m.cash)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('cashflow.bank')}</dt>
              <dd className="tabular font-medium text-slate-900">{num(row.m.bank)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('cashflow.lipaNamba')}</dt>
              <dd className="tabular font-medium text-slate-900">{num(row.m.lipaNamba)}</dd>
            </div>
            {lipa.map((x) => (
              <div key={x.m} className="flex justify-between gap-4 pl-3 text-[12.5px] text-slate-500">
                <dt>· {t(`payment.${x.m}`)}</dt>
                <dd className="tabular">{num(x.v)}</dd>
              </div>
            ))}
            {row.m.credit > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-amber-700">{t('money2.credit')}</dt>
                <dd className="tabular font-medium text-amber-700">{num(row.m.credit)}</dd>
              </div>
            )}
            <div className="mt-2 flex justify-between gap-4 border-t border-line pt-2.5 font-semibold">
              <dt className="text-slate-900">{t('closing.totalSales')}</dt>
              <dd className="tabular text-slate-900">{num(row.m.total)}</dd>
            </div>
            {workshop.total > 0 && (
              <div className="flex justify-between gap-4 pl-3 text-[12.5px] text-slate-500">
                <dt>· {t('closing.workshopIncl', { cash: num(workshop.cash) })}</dt>
                <dd className="tabular">{num(workshop.total)}</dd>
              </div>
            )}
          </dl>
          <dl className="flex flex-col space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm">
            <p className="mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('closing.cashCalc')}</p>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('closing.cashSales')}</dt>
              <dd className="tabular font-medium text-slate-900">{num(row.m.cash)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('nav.expenses')}</dt>
              <dd className="tabular font-medium text-red-600">{row.m.expenseTotal ? `−${num(row.m.expenseTotal)}` : '—'}</dd>
            </div>
            {row.m.debtCash > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">{t('money2.debtCash')}</dt>
                <dd className="tabular font-medium text-emerald-700">+{num(row.m.debtCash)}</dd>
              </div>
            )}
            <div className="mt-auto flex justify-between gap-4 border-t border-emerald-200 pt-2.5 text-base font-semibold">
              <dt className="text-slate-900">= {t('closing.cashOnHand')}</dt>
              <dd className={cn('tabular whitespace-nowrap', row.m.cashOnHand < 0 ? 'text-red-600' : 'text-emerald-700')}>{tzs(row.m.cashOnHand)}</dd>
            </div>
          </dl>
        </div>

        {row.m.debtPayments.length > 0 && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 text-sm">
            <p className="mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('closing.debtsToday')}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-[13px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-slate-500">
                    <th className="py-1 pr-2 font-medium">{t('debts.customer')}</th>
                    <th className="py-1 pr-2 font-medium">{t('debts.sale')}</th>
                    <th className="py-1 pr-2 font-medium">{t('debts.where')}</th>
                    <th className="py-1 text-right font-medium">{t('common.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {row.m.debtPayments.map((d) => {
                    const sale = sales.find((x) => x.id === d.saleId)
                    return (
                      <tr key={d.id} className="border-t border-sky-100">
                        <td className="py-1.5 pr-2 text-slate-900">
                          {L.customer(sale?.customerId ?? null)?.name ?? '—'}
                          <span className="block text-[11.5px] text-slate-500">{d.code}</span>
                        </td>
                        <td className="py-1.5 pr-2 font-mono text-[12px] text-slate-700">{sale?.receiptNo ?? '—'}</td>
                        <td className={cn('py-1.5 pr-2', d.method === 'cash' ? 'font-medium text-emerald-700' : 'text-slate-700')}>{t(`debts.method.${d.method}`)}</td>
                        <td className="tabular py-1.5 text-right font-medium text-slate-900">{num(d.amount)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <dl className="mt-2 space-y-1 border-t border-sky-200 pt-2">
              {(
                [
                  ['cash', row.m.debtCash, t('closing.debtCashNote')],
                  ['bank', row.m.debtBank, t('closing.notInShop')],
                  ['mobile', row.m.debtMobile, t('closing.notInShop')],
                ] as const
              )
                .filter((x) => x[1] > 0)
                .map(([k, v, note]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-slate-600">
                      {t(`debts.method.${k}`)} <span className="text-[11.5px] text-slate-400">({note})</span>
                    </dt>
                    <dd className={cn('tabular font-medium', k === 'cash' ? 'text-emerald-700' : 'text-slate-900')}>{num(v)}</dd>
                  </div>
                ))}
              <div className="flex justify-between gap-4 font-semibold">
                <dt className="text-slate-900">{t('closing.debtsTotal')}</dt>
                <dd className="tabular text-slate-900">{num(row.m.debtCash + row.m.debtBank + row.m.debtMobile)}</dd>
              </div>
            </dl>
          </div>
        )}

        {cash > 0 ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-slate-900">{t('closing.whereCash', { amount: tzs(cash) })}</p>
            <div className="grid grid-cols-3 gap-2">
              {choices.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setChoice(c.key)}
                  className={cn(
                    'flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[12.5px] font-medium transition',
                    choice === c.key ? 'border-navy-700 bg-navy-50 text-navy-900 ring-1 ring-navy-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                  )}
                >
                  <c.icon className="size-5" />
                  {c.label}
                </button>
              ))}
            </div>

            {choice !== 'safe' && (
              <div className="grid gap-4 sm:grid-cols-2">
                {choice === 'split' ? (
                  <Field label={t('closing.depositAmount')} required error={errors.amount}>
                    <AmountInput
                      value={amount}
                      onValueChange={(v) => {
                        setAmount(v)
                        setErrors((x) => ({ ...x, amount: undefined }))
                      }}
                      suffix="TZS"
                      invalid={!!errors.amount}
                      className="tabular"
                    />
                  </Field>
                ) : (
                  <Field label={t('closing.depositAmount')}>
                    <Input value={num(cash)} readOnly suffix="TZS" className="tabular" />
                  </Field>
                )}
                <Field label={t('closing.depositRef')}>
                  <Input value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={t('closing.depositRefPh')} />
                </Field>
                <Field label={t('closing.depositSlip')} required error={errors.slip} className="sm:col-span-2">
                  <AttachmentPicker
                    value={slip}
                    onChange={(a) => {
                      setSlip(a)
                      setErrors((x) => ({ ...x, slip: undefined }))
                    }}
                    invalid={!!errors.slip}
                  />
                </Field>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-amber-50 px-3 py-2">
                <p className="text-xs text-amber-800">{t('closing.keptInSafe')}</p>
                <p className="tabular font-semibold text-amber-900">{tzs(kept)}</p>
              </div>
              <div className="rounded-lg bg-sky-50 px-3 py-2">
                <p className="text-xs text-sky-800">{t('closing.deposited')}</p>
                <p className="tabular font-semibold text-sky-900">{tzs(deposited)}</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t('closing.noCash')}</p>
        )}

        <p className="text-xs text-slate-500">{t('closing.closeNote')}</p>
      </div>
    </Modal>
  )
}

/** The accountant's review: everything that happened to the day's money, down to the cash that should be in hand. */
function ReviewModal({
  row,
  onClose,
  onConfirm,
  onReject,
  onResolve,
}: {
  row: Row
  onClose: () => void
  /** accountant: approve, with an optional comment for the branch */
  onConfirm?: (note: string) => Promise<void>
  /** accountant: reject with a reason and evidence */
  onReject?: (reason: string, evidence: string | null) => Promise<void>
  /** General Manager: settle a rejected day with a note */
  onResolve?: (note: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const L = useLookups()
  const [busy, setBusy] = useState(false)
  const c = row.c!
  const lines = row.m.sales.flatMap((s) => s.items.map((it) => ({ s, it })))
  const discount = row.m.sales.reduce((a, s) => a + s.discount, 0)
  // Figures saved when the branch closed the day. What remains after expenses is held as cash, in the bank and on Lipa Namba.
  const remaining = c.total - c.expenseTotal + (c.debtCash ?? 0)
  const held = [
    { label: t('closing.cashInHand'), v: c.cashOnHand },
    { label: t('cashflow.bank'), v: c.bank },
    { label: t('cashflow.lipaNamba'), v: c.lipaNamba },
    ...(c.credit ? [{ label: t('money2.credit'), v: c.credit }] : []),
  ]
  const th = 'px-3 py-2 text-left text-[12px] font-semibold text-slate-700'
  const [receiptBtn, receiptViewer] = useReceiptViewer()

  const [mode, setMode] = useState<'review' | 'reject'>(onResolve ? 'reject' : 'review')
  const [text, setText] = useState('')
  const [evidence, setEvidence] = useState<Attachment | null>(null)
  const [textError, setTextError] = useState('')
  const decide = async () => {
    if (text.trim().length < 5) return setTextError(t(onResolve ? 'closing.noteRequired' : 'closing.reasonRequired'))
    setBusy(true)
    try {
      if (onResolve) await onResolve(text.trim())
      else await onReject?.(text.trim(), evidence?.url ?? null)
      onClose()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const [comment, setComment] = useState('')
  const confirm = async () => {
    setBusy(true)
    try {
      await onConfirm?.(comment.trim())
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
      subtitle={t('closing.submittedBy', { name: c.autoClosed ? t('closing.bySystem') : L.user(c.submittedBy ?? '')?.name, time: fmtDateTime(c.submittedAt) })}
      footer={
        mode === 'reject' && (onReject || onResolve) ? (
          <>
            <Button variant="secondary" onClick={onResolve ? onClose : () => setMode('review')} disabled={busy}>
              {t(onResolve ? 'common.cancel' : 'closing.back')}
            </Button>
            <Button variant={onResolve ? 'primary' : 'danger'} icon={onResolve ? Gavel : XCircle} loading={busy} onClick={decide}>
              {t(onResolve ? 'closing.settleConfirm' : 'closing.rejectConfirm')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {onConfirm ? t('common.cancel') : t('common.close')}
            </Button>
            {onReject && (
              <Button variant="danger" icon={XCircle} onClick={() => setMode('reject')} disabled={busy}>
                {t('closing.reject')}
              </Button>
            )}
            {onConfirm && (
              <Button variant="success" icon={BadgeCheck} loading={busy} onClick={confirm}>
                {t('closing.verify')}
              </Button>
            )}
          </>
        )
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
                  <th className={`${th} text-right`}>{t('closing.unitPrice')}</th>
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
                        {s.receiptNo} · <PaymentLabel method={s.paymentMethod} splits={s.splits} />
                        {s.reference && <span>· {s.reference}</span>}
                        {it === s.items[0] && receiptBtn(s.attachmentUrl, `${t('closing.receiptPhoto')} · ${s.receiptNo}`)}
                      </div>
                    </td>
                    <td className="tabular px-3 py-2 text-right">{qtyText(it)}</td>
                    <td className="tabular px-3 py-2 text-right text-slate-600">{num(it.price)}</td>
                    <td className="tabular px-3 py-2 text-right font-medium text-slate-900">{num(it.qty * it.price)}</td>
                  </tr>
                ))}
                {discount > 0 && (
                  <tr>
                    <td />
                    <td className="tabular px-3 py-2 text-right text-red-600">−{num(discount)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-slate-50/70 font-semibold">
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
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span>
                          {e.code}
                          {e.payee ? ` · ${e.payee}` : ''}
                        </span>
                        <PaidFromPill from={e.paidFrom} />
                        {receiptBtn(e.receiptUrl, `${t('closing.receiptPhoto')} · ${e.code}`)}
                      </div>
                    </td>
                    <td className="tabular px-3 py-2 text-right font-medium text-red-600">{num(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-slate-50/70 font-semibold">
                  <td colSpan={2} className="px-3 py-2 text-slate-800">
                    {row.m.safeExpenseTotal ? t('expenses.totalFromCash') : t('closing.totalExpenses')}
                  </td>
                  <td className="tabular px-3 py-2 text-right text-red-600">{num(row.m.expenseTotal)}</td>
                </tr>
                {row.m.safeExpenseTotal > 0 && (
                  <tr className="bg-amber-50/70 font-semibold">
                    <td colSpan={2} className="px-3 py-2 text-amber-900">
                      {t('expenses.totalFromSafe')}
                    </td>
                    <td className="tabular px-3 py-2 text-right text-amber-800">{num(row.m.safeExpenseTotal)}</td>
                  </tr>
                )}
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
            {c.debtCash > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">
                  <span className="mr-1 text-slate-400">+</span>
                  {t('money2.debtCash')}
                </dt>
                <dd className="tabular font-medium text-emerald-700">{num(c.debtCash)}</dd>
              </div>
            )}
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

        <section className="rounded-xl border border-line p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t('closing.cashWhere')}</h3>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">{t('closing.keptInSafe')}</dt>
              <dd className="tabular font-medium text-slate-900">{num(c.keptInSafe)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">
                {t('closing.deposited')}
                {c.depositReference && <span className="text-slate-400"> · {c.depositReference}</span>}
              </dt>
              <dd className="tabular font-medium text-slate-900">{num(c.deposited)}</dd>
            </div>
          </dl>
          {c.depositSlipUrl && <AttachmentLink url={c.depositSlipUrl} label={t('closing.viewSlip')} className="mt-3" />}
        </section>
      </div>
      {c.verifyNote && (
        <section className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm">
          <h3 className="font-semibold text-emerald-800">{t('closing.commentBy', { name: L.user(c.verifiedBy ?? '')?.name ?? '', time: c.verifiedAt ? fmtDateTime(c.verifiedAt) : '' })}</h3>
          <p className="mt-1 whitespace-pre-line text-emerald-900">{c.verifyNote}</p>
        </section>
      )}
      {onConfirm && mode === 'review' && (
        <section className="mt-4">
          <Field label={t('closing.comment')} hint={t('closing.commentHint')}>
            <textarea
              value={comment}
              maxLength={1000}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
              placeholder={t('closing.commentPh')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-500 focus:outline-none"
            />
          </Field>
        </section>
      )}
      {c.rejectReason && (
        <section className="mt-4 rounded-xl border border-red-200 bg-red-50/60 p-4 text-sm">
          <h3 className="font-semibold text-red-800">{t('closing.rejectedBy', { name: L.user(c.rejectedBy ?? '')?.name ?? '', time: c.rejectedAt ? fmtDateTime(c.rejectedAt) : '' })}</h3>
          <p className="mt-1 whitespace-pre-line text-red-900">{c.rejectReason}</p>
          {c.rejectEvidenceUrl && <AttachmentLink url={c.rejectEvidenceUrl} label={t('closing.viewEvidence')} className="mt-2" />}
        </section>
      )}
      {c.resolveNote && (
        <section className="mt-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm">
          <h3 className="font-semibold text-violet-800">{t('closing.resolvedBy', { name: L.user(c.resolvedBy ?? '')?.name ?? '', time: c.resolvedAt ? fmtDateTime(c.resolvedAt) : '' })}</h3>
          <p className="mt-1 whitespace-pre-line text-violet-900">{c.resolveNote}</p>
        </section>
      )}
      {mode === 'reject' && (onReject || onResolve) && (
        <section className="mt-4 space-y-3 rounded-xl border-2 border-dashed border-slate-300 p-4">
          <p className="text-sm text-slate-600">{t(onResolve ? 'closing.settleHelp' : 'closing.rejectHelp')}</p>
          <Field label={t(onResolve ? 'closing.settleNote' : 'closing.rejectReason')} required error={textError}>
            <textarea
              value={text}
              autoFocus
              onChange={(e) => {
                setText(e.target.value)
                setTextError('')
              }}
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-500 focus:outline-none"
            />
          </Field>
          {onReject && (
            <Field label={t('closing.evidence')} hint={t('closing.evidenceHint')}>
              <AttachmentPicker value={evidence} onChange={setEvidence} />
            </Field>
          )}
        </section>
      )}
      {receiptViewer}
    </Modal>
  )
}

/** The closing table's frame: a navy panel on the dashboard, a plain card on its own page */
function Frame({ embedded, title, subtitle, action, children }: { embedded: boolean; title: ReactNode; subtitle: ReactNode; action: ReactNode; children: ReactNode }) {
  if (embedded)
    return (
      <Panel tone="navy" icon={ClipboardCheck} title={title} subtitle={subtitle} action={action}>
        {children}
      </Panel>
    )
  return (
    <Card>
      <CardHeader className="flex-wrap" title={title} subtitle={subtitle} action={action} />
      {children}
    </Card>
  )
}
