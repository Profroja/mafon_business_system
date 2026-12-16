import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { ArrowUpFromLine, Banknote, Eye, ChevronLeft, ChevronRight, Copy, HandCoins, Landmark, Smartphone, Vault, Wallet } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, CardHeader, Field, Input, PageHeader, Select, Textarea } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { NoBranchesYet, useLookups, expensePurpose } from '@/components/domain'
import { useData } from '@/store/data'
import { canWrite, companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { AttachmentPicker, type Attachment } from '@/components/AttachmentPicker'
import { toastError } from '@/lib/errors'
import type { Remittance } from '@/data/types'
import { dayMoney, sumMoney, weekDays, type DayMoney } from '@/lib/money'
import { Modal } from '@/components/ui/overlays'
import { ExportMenu } from '@/components/ExportMenu'
import type { ReportDoc } from '@/lib/report'
import { expensesTable, moneySummary, productsSoldTable, weekMoneyTable } from '@/lib/moneyReports'
import { cn, fmtDate, fmtDateTime, isoDay, num, tzs, tzsCompact } from '@/lib/utils'

/** embedded: just the week selector and table, for the managers' dashboard */
export default function CashFlow({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const branches = useData((s) => s.branches)
  const closings = useData((s) => s.closings)
  const remittances = useData((s) => s.remittances)
  const [takingOut, setTakingOut] = useState(false)

  const [offset, setOffset] = useState(0) // this week by default
  const [branch, setBranch] = useState<string>(scope ?? 'all')
  const branchId = scope ?? (branch === 'all' ? null : branch)

  const [viewing, setViewing] = useState<DayMoney | null>(null)
  const days = weekDays(offset)
  const today = isoDay(new Date())
  const rows = useMemo(() => days.map((d) => dayMoney(sales, expenses, d, branchId)), [days.join(), sales, expenses, branchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tot = sumMoney(rows)
  const first = `${days[0]}T12:00:00`
  const last = `${days[6]}T12:00:00`
  const rangeLabel = `${fmtDate(first, { day: 'numeric', month: 'short' })} – ${fmtDate(last)}`
  const where = branchId ? L.branch(branchId)?.name : t('common.allBranches')

  // Safe: cash put in when days are closed (not banked), minus what was taken out since. All time, per branch.
  const safeRows = (scope ? branches.filter((b) => b.id === scope) : branchId ? branches.filter((b) => b.id === branchId) : branches).map((b) => {
    const put = closings.filter((c) => c.branchId === b.id).reduce((a, c) => a + c.keptInSafe, 0)
    const out = remittances.filter((r) => r.branchId === b.id).reduce((a, r) => a + r.amount, 0)
    return { b, put, out, balance: put - out }
  })
  const safeTot = safeRows.reduce((a, r) => ({ put: a.put + r.put, out: a.out + r.out, balance: a.balance + r.balance }), { put: 0, out: 0, balance: 0 })
  const balanceOf = (id: string) => safeRows.find((r) => r.b.id === id)?.balance ?? 0

  // Where the cash went this week: bank deposits made at closing, and cash taken out of the safe
  type Move = { key: string; day: string; time?: string; branchId: string; kind: string; details: string; amount: number; by: string; url: string | null }
  const inWeek = (d: string) => d >= days[0] && d <= days[6]
  const moves: Move[] = [
    ...closings
      .filter((c) => c.deposited > 0 && inWeek(c.day) && (!branchId || c.branchId === branchId))
      .map((c) => ({ key: c.id, day: c.day, branchId: c.branchId, kind: t('cashflow.kindClosing'), details: c.depositReference, amount: c.deposited, by: c.submittedBy, url: c.depositSlipUrl })),
    ...remittances
      .filter((r) => inWeek(isoDay(new Date(r.date))) && (!branchId || r.branchId === branchId))
      .map((r: Remittance) => ({
        key: r.id,
        day: isoDay(new Date(r.date)),
        time: r.date,
        branchId: r.branchId,
        kind: r.channel === 'bank' ? t('cashflow.kindBank') : t('cashflow.kindOther'),
        details: [r.recipient, r.reference, r.note].filter(Boolean).join(' · '),
        amount: r.amount,
        by: r.recordedBy,
        url: r.receiptUrl,
      })),
  ].sort((a, b) => b.day.localeCompare(a.day))
  const canTakeOut = canWrite(user, 'cashflow')

  const formula = `${num(tot.total)} − ${num(tot.expenseTotal)} − ${num(tot.bank)} − ${num(tot.lipaNamba)} = ${num(tot.cashOnHand)}`

  const copy = async () => {
    const lines = [
      `*${t('cashflow.title').toUpperCase()} – ${where}*`,
      rangeLabel,
      '',
      ...rows.map((r) => {
        const exp = r.expenses.map((e) => `${num(e.amount)} ${expensePurpose(e, t)}`).join(', ')
        return `${fmtDate(`${r.day}T12:00:00`, { day: '2-digit', month: '2-digit' })} | ${t('cashflow.takings')}: ${num(r.total)}${exp ? ` | ${t('nav.expenses')}: ${exp}` : ''}${r.bank ? ` | ${t('cashflow.bank')}: ${num(r.bank)}` : ''}${r.lipaNamba ? ` | ${t('cashflow.lipaNamba')}: ${num(r.lipaNamba)}` : ''}`
      }),
      '',
      `${t('common.total')}: ${t('cashflow.takings')} ${num(tot.total)} | ${t('nav.expenses')} ${num(tot.expenseTotal)} | ${t('cashflow.bank')} ${num(tot.bank)} | ${t('cashflow.lipaNamba')} ${num(tot.lipaNamba)}`,
      `*${t('cashflow.remaining')}: ${formula}*`,
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast.success(t('closing.copied'))
    } catch {
      toast.error(t('closing.copyFailed'))
    }
  }

  const buildDoc = (): ReportDoc => {
    const past = rows.filter((r) => r.day <= today)
    return {
      file: `mafon-cash-flow-${days[0]}`,
      title: t('cashflow.title'),
      subtitle: `${where} · ${rangeLabel}`,
      meta: [
        { label: t('report.branch'), value: where ?? '' },
        { label: t('report.period'), value: rangeLabel },
      ],
      summary: moneySummary(t, tot),
      sections: [
        { title: t('cashflow.weekTable'), tables: [weekMoneyTable(t, past)] },
        {
          title: t('dashboard.productsSold'),
          tables: [
            productsSoldTable(
              t,
              L,
              past.flatMap((r) => r.sales),
              !branchId,
            ),
          ],
        },
        {
          title: t('cashflow.safeTitle'),
          tables: [
            {
              headers: [t('common.branch'), t('cashflow.safeIn'), t('cashflow.safeOut'), t('cashflow.safeBalance')],
              align: ['l', 'r', 'r', 'r'],
              rows: safeRows.map((r) => [r.b.name, r.put, r.out, r.balance < 0 ? { v: r.balance, tone: 'red' as const } : { v: r.balance, bold: true }]),
              foot: [t('common.total'), safeTot.put, safeTot.out, safeTot.balance],
            },
          ],
        },
        {
          title: t('cashflow.movements'),
          tables: [
            {
              headers: [t('common.date'), ...(branchId ? [] : [t('common.branch')]), t('cashflow.type'), t('cashflow.details'), t('closing.amount'), t('report.preparedBy')],
              align: ['l', ...(branchId ? [] : ['l' as const]), 'l', 'l', 'r', 'l'],
              rows: moves.map((m) => [fmtDate(`${m.day}T12:00:00`), ...(branchId ? [] : [L.branch(m.branchId)?.name ?? '']), m.kind, m.details || '—', m.amount, L.user(m.by)?.name ?? '']),
              foot: [t('common.total'), ...(branchId ? [] : ['']), '', '', moves.reduce((a, m) => a + m.amount, 0), ''],
              empty: t('cashflow.noMovements'),
            },
          ],
        },
        {
          title: t('nav.expenses'),
          tables: [
            expensesTable(
              t,
              L,
              past.flatMap((r) => r.expenses),
              { withBranch: !branchId, withDate: true },
            ),
          ],
        },
      ],
    }
  }

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      {!embedded && (
        <PageHeader
          title={t('cashflow.title')}
          subtitle={t('cashflow.subtitle')}
          actions={
            <>
              <Button variant="secondary" icon={Copy} onClick={copy}>
                {t('closing.copyWhatsapp')}
              </Button>
              <ExportMenu build={buildDoc} />
            </>
          }
        />
      )}

      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-line">
            <button onClick={() => setOffset(offset - 1)} className="grid size-9 cursor-pointer place-items-center text-slate-500 hover:text-slate-900" aria-label="-1">
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-52 border-x border-line px-3 py-2 text-center text-sm font-medium text-slate-800">{rangeLabel}</span>
            <button
              disabled={offset >= 0}
              onClick={() => setOffset(offset + 1)}
              className="grid size-9 cursor-pointer place-items-center text-slate-500 hover:text-slate-900 disabled:opacity-30"
              aria-label="+1"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <span className="hidden text-xs text-slate-500 sm:inline">{offset === 0 ? t('cashflow.thisWeek') : offset === -1 ? t('cashflow.lastWeek') : ''}</span>
        </div>
        {!embedded && companyWide(user.role) && !scope && (
          <div className="w-full sm:w-56">
            <Select value={branch} onChange={(e) => setBranch(e.target.value)} className="h-9">
              <option value="all">{t('common.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </Card>

      {!embedded && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard label={t('cashflow.takings')} value={tzsCompact(tot.total)} icon={Banknote} accent="navy" foot={tzs(tot.total)} />
          <KpiCard label={t('nav.expenses')} value={tzsCompact(tot.expenseTotal)} icon={Wallet} accent="red" foot={tzs(tot.expenseTotal)} />
          <KpiCard label={t('cashflow.bank')} value={tzsCompact(tot.bank)} icon={Landmark} accent="sky" foot={tzs(tot.bank)} />
          <KpiCard label={t('cashflow.lipaNamba')} value={tzsCompact(tot.lipaNamba)} icon={Smartphone} accent="violet" foot={tzs(tot.lipaNamba)} />
          <KpiCard label={t('cashflow.remaining')} value={tzsCompact(tot.cashOnHand)} icon={HandCoins} accent="green" foot={tzs(tot.cashOnHand)} />
        </div>
      )}

      <Card className="min-w-0">
        <CardHeader title={t('cashflow.weekTable')} subtitle={`${where} · ${rangeLabel}`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-line bg-slate-50/70 text-left text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">
                <SnTh />
                <th className="px-5 py-2.5">{t('common.date')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.takings')}</th>
                <th className="px-3 py-2.5 text-right">{t('nav.expenses')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.bank')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.lipaNamba')}</th>
                <th className="px-5 py-2.5 text-right">{t('closing.cashOnHand')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => {
                const future = r.day > today
                return (
                  <tr key={r.day} className={cn(future && 'text-slate-300')}>
                    <SnTd n={i + 1} />
                    <td className="px-5 py-3 whitespace-nowrap">
                      <p className={cn('font-medium', future ? 'text-slate-300' : 'text-slate-800')}>
                        {fmtDate(`${r.day}T12:00:00`, {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </p>
                      <p className="text-xs text-slate-400 first-letter:uppercase">{fmtDate(`${r.day}T12:00:00`, { weekday: 'long' })}</p>
                    </td>
                    <td className="tabular px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{future ? '' : r.total ? num(r.total) : '—'}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      {r.expenses.length ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="tabular font-medium text-red-600">{num(r.expenseTotal)}</span>
                          <Button size="sm" variant="secondary" icon={Eye} onClick={() => setViewing(r)}>
                            {t('common.view')}
                          </Button>
                        </span>
                      ) : (
                        !future && <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap text-slate-700">{r.bank ? num(r.bank) : !future && <span className="text-slate-300">—</span>}</td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap text-slate-700">{r.lipaNamba ? num(r.lipaNamba) : !future && <span className="text-slate-300">—</span>}</td>
                    <td className="tabular px-5 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{future ? '' : num(r.cashOnHand)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50/70 font-bold">
                <td colSpan={2} className="px-5 py-3 text-slate-900 uppercase">
                  {t('common.total')}
                </td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-slate-900">{num(tot.total)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-red-600">{num(tot.expenseTotal)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-slate-900">{num(tot.bank)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-slate-900">{num(tot.lipaNamba)}</td>
                <td className="tabular px-5 py-3 text-right whitespace-nowrap text-navy-900">{num(tot.cashOnHand)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      {!embedded && (
        <Card className="min-w-0">
          <CardHeader
            title={t('cashflow.safeTitle')}
            subtitle={t('cashflow.safeSub')}
            action={
              canTakeOut && (
                <Button size="sm" icon={ArrowUpFromLine} onClick={() => setTakingOut(true)}>
                  {t('cashflow.takeOut')}
                </Button>
              )
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line bg-slate-50/70 text-left text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">
                  <SnTh />
                  <th className="px-5 py-2.5">{t('common.branch')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashflow.safeIn')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashflow.safeOut')}</th>
                  <th className="px-5 py-2.5 text-right">{t('cashflow.safeBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeRows.map((r, i) => (
                  <tr key={r.b.id}>
                    <SnTd n={i + 1} />
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-slate-800">
                      <span className="inline-flex items-center gap-2">
                        <Vault className="size-4 text-amber-600" />
                        {r.b.name}
                      </span>
                    </td>
                    <td className="tabular px-3 py-3 text-right text-slate-700">{num(r.put)}</td>
                    <td className="tabular px-3 py-3 text-right text-red-600">{r.out ? `−${num(r.out)}` : '—'}</td>
                    <td className={cn('tabular px-5 py-3 text-right font-semibold', r.balance < 0 ? 'text-red-600' : 'text-slate-900')}>{num(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
              {safeRows.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50/70 font-bold">
                    <td colSpan={2} className="px-5 py-3 text-slate-900 uppercase">
                      {t('common.total')}
                    </td>
                    <td className="tabular px-3 py-3 text-right">{num(safeTot.put)}</td>
                    <td className="tabular px-3 py-3 text-right text-red-600">{num(safeTot.out)}</td>
                    <td className="tabular px-5 py-3 text-right text-navy-900">{num(safeTot.balance)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}

      {!embedded && (
        <Card className="min-w-0">
          <CardHeader title={t('cashflow.movements')} subtitle={`${t('cashflow.movementsSub')} · ${where} · ${rangeLabel}`} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line bg-slate-50/70 text-left text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">
                  <SnTh />
                  <th className="px-5 py-2.5">{t('common.date')}</th>
                  {!branchId && <th className="px-3 py-2.5">{t('common.branch')}</th>}
                  <th className="px-3 py-2.5">{t('cashflow.type')}</th>
                  <th className="hidden px-3 py-2.5 md:table-cell">{t('cashflow.details')}</th>
                  <th className="px-3 py-2.5 text-right">{t('closing.amount')}</th>
                  <th className="px-5 py-2.5 text-right">{t('cashflow.receipt')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {moves.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      {t('cashflow.noMovements')}
                    </td>
                  </tr>
                )}
                {moves.map((m, i) => (
                  <tr key={m.key}>
                    <SnTd n={i + 1} />
                    <td className="px-5 py-3 whitespace-nowrap">
                      <p className="font-medium text-slate-800">{m.time ? fmtDateTime(m.time) : fmtDate(`${m.day}T12:00:00`)}</p>
                      <p className="text-xs text-slate-400">{L.user(m.by)?.name}</p>
                    </td>
                    {!branchId && <td className="px-3 py-3 whitespace-nowrap text-slate-600">{L.branch(m.branchId)?.name}</td>}
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700">{m.kind}</td>
                    <td className="hidden max-w-xs truncate px-3 py-3 text-slate-600 md:table-cell" title={m.details}>
                      {m.details || '—'}
                    </td>
                    <td className="tabular px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{num(m.amount)}</td>
                    <td className="px-5 py-3 text-right">
                      {m.url ? (
                        <a href={m.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-navy-700 hover:underline">
                          {t('cashflow.viewReceipt')}
                        </a>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {takingOut && <TakeOutModal branchId={scope ?? branchId} balanceOf={balanceOf} onClose={() => setTakingOut(false)} />}

      {viewing && (
        <Modal
          open
          onClose={() => setViewing(null)}
          title={t('cashflow.dayExpenses', { day: fmtDate(`${viewing.day}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long' }) })}
          subtitle={where}
          footer={
            <Button variant="secondary" onClick={() => setViewing(null)}>
              {t('common.close')}
            </Button>
          }
        >
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/70 text-left text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">{t('table.serial')}</th>
                  <th className="px-3 py-2">{t('closing.purpose')}</th>
                  {!branchId && <th className="px-3 py-2">{t('common.branch')}</th>}
                  <th className="px-3 py-2 text-right">{t('closing.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewing.expenses.map((e, i) => (
                  <tr key={e.id}>
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{expensePurpose(e, t)}</div>
                      <div className="text-xs text-slate-500">
                        {e.code}
                        {e.payee ? ` · ${e.payee}` : ''}
                        {e.note ? ` · ${e.note}` : ''}
                      </div>
                    </td>
                    {!branchId && <td className="px-3 py-2 whitespace-nowrap text-slate-600">{L.branch(e.branchId)?.name}</td>}
                    <td className="tabular px-3 py-2 text-right font-medium text-red-600">{num(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-slate-50/70 font-semibold">
                  <td colSpan={branchId ? 2 : 3} className="px-3 py-2 text-slate-800">
                    {t('closing.totalExpenses')}
                  </td>
                  <td className="tabular px-3 py-2 text-right text-red-600">{num(viewing.expenseTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Modal>
      )}
    </div>
  )
}

/** Record cash taken out of a branch safe: banked or used for another purpose, with its receipt (required). */
function TakeOutModal({ branchId, balanceOf, onClose }: { branchId: string | null; balanceOf: (id: string) => number; onClose: () => void }) {
  const { t } = useTranslation()
  const branches = useData((s) => s.branches)
  const addRemittance = useData((s) => s.addRemittance)
  const today = isoDay(new Date())
  const [branch, setBranch] = useState(branchId ?? branches[0]?.id ?? '')
  const [date, setDate] = useState(today)
  const [channel, setChannel] = useState<'bank' | 'other'>('bank')
  const [amount, setAmount] = useState('')
  const [recipient, setRecipient] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [receipt, setReceipt] = useState<Attachment | null>(null)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [busy, setBusy] = useState(false)
  const available = balanceOf(branch)
  const amt = Number(amount) || 0

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!(amt > 0)) e.amount = t('validation.positive')
    else if (amt > available) e.amount = t('cashflow.tooMuch', { amount: tzs(available) })
    if (!recipient.trim()) e.recipient = t('validation.required')
    if (!receipt) e.receipt = t('cashflow.receiptRequired')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await addRemittance({
        branchId: branch,
        date: date === today ? new Date().toISOString() : new Date(`${date}T12:00:00`).toISOString(),
        amount: amt,
        channel,
        recipient: recipient.trim(),
        reference: reference.trim(),
        note: note.trim(),
        receiptFile: receipt!.url,
      })
      toast.success(t('cashflow.saved'))
      onClose()
    } catch (err) {
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('cashflow.takeOut')}
      subtitle={t('cashflow.takeOutSub')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button icon={ArrowUpFromLine} loading={busy} onClick={submit}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          {(['bank', 'other'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChannel(c)}
              className={cn(
                'flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-3 text-[13px] font-medium transition',
                channel === c ? 'border-navy-700 bg-navy-50 text-navy-900 ring-1 ring-navy-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
              )}
            >
              {c === 'bank' ? <Landmark className="size-4" /> : <HandCoins className="size-4" />}
              {c === 'bank' ? t('cashflow.toBank') : t('cashflow.otherUse')}
            </button>
          ))}
        </div>
        <Field label={t('common.branch')} required>
          <Select value={branch} onChange={(e) => setBranch(e.target.value)} disabled={!!branchId}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('common.date')} required>
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('closing.amount')} required error={errors.amount} hint={t('cashflow.available', { amount: tzs(available) })}>
          <Input
            type="number"
            min={0}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              setErrors((x) => ({ ...x, amount: undefined }))
            }}
            suffix="TZS"
            invalid={!!errors.amount}
            className="tabular"
          />
        </Field>
        <Field label={t('cashflow.reference')}>
          <Input value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={t('closing.depositRefPh')} />
        </Field>
        <Field label={channel === 'bank' ? t('cashflow.bankAccount') : t('cashflow.usedFor')} required error={errors.recipient} className="sm:col-span-2">
          <Input
            value={recipient}
            onChange={(e) => {
              setRecipient(e.target.value)
              setErrors((x) => ({ ...x, recipient: undefined }))
            }}
            placeholder={channel === 'bank' ? t('cashflow.bankAccountPh') : t('cashflow.usedForPh')}
            invalid={!!errors.recipient}
          />
        </Field>
        <Field label={t('expenses.note')} className="sm:col-span-2">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[60px]" />
        </Field>
        <Field label={t('cashflow.receipt')} required error={errors.receipt} className="sm:col-span-2">
          <AttachmentPicker
            value={receipt}
            onChange={(a) => {
              setReceipt(a)
              setErrors((x) => ({ ...x, receipt: undefined }))
            }}
            invalid={!!errors.receipt}
          />
        </Field>
      </div>
    </Modal>
  )
}
