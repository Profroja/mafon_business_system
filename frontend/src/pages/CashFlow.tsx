import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { Banknote, Eye, ChevronLeft, ChevronRight, Copy, HandCoins, Landmark, Smartphone, Wallet } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, CardHeader, PageHeader, Select } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { NoBranchesYet, useLookups, expensePurpose, PaidFromPill } from '@/components/domain'
import { useData } from '@/store/data'
import { companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { dayMoney, sumMoney, weekDays, type DayMoney } from '@/lib/money'
import { Modal } from '@/components/ui/overlays'
import { ExportMenu } from '@/components/ExportMenu'
import { useReceiptViewer } from '@/components/ReceiptViewer'
import type { ReportDoc } from '@/lib/report'
import { expensesTable, moneySummary, productsSoldTable, weekMoneyTable } from '@/lib/moneyReports'
import { cn, fmtDate, isoDay, num, tzs } from '@/lib/utils'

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
  const [receiptBtn, receiptViewer] = useReceiptViewer()

  const [offset, setOffset] = useState(0) // this week by default
  const [branch, setBranch] = useState<string>(scope ?? 'all')
  const branchId = scope ?? (branch === 'all' ? null : branch)

  const [viewing, setViewing] = useState<DayMoney | null>(null)
  const days = weekDays(offset)
  const today = isoDay(new Date())
  const rows = useMemo(() => days.map((d) => dayMoney(sales, expenses, d, branchId)), [days.join(), sales, expenses, branchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tot = sumMoney(rows)
  // where each day's cash went when the day was closed: kept in the safe, or taken to the bank (with the slip)
  const closedOn = (day: string) => closings.filter((c) => c.day === day && (!branchId || c.branchId === branchId))
  const custody = (day: string) => {
    const cs = closedOn(day)
    return { closed: cs.length > 0, kept: cs.reduce((a, c) => a + c.keptInSafe, 0), deposited: cs.reduce((a, c) => a + c.deposited, 0), slips: cs.filter((c) => c.deposited > 0 && c.depositSlipUrl) }
  }
  const weekCustody = days.map(custody)
  const keptTot = weekCustody.reduce((a, c) => a + c.kept, 0)
  const depositedTot = weekCustody.reduce((a, c) => a + c.deposited, 0)
  const first = `${days[0]}T12:00:00`
  const last = `${days[6]}T12:00:00`
  const rangeLabel = `${fmtDate(first, { day: 'numeric', month: 'short' })} – ${fmtDate(last)}`
  const where = branchId ? L.branch(branchId)?.name : t('common.allBranches')

  const formula = `${num(tot.total)} − ${num(tot.expenseTotal)} − ${num(tot.bank)} − ${num(tot.lipaNamba)}${tot.credit ? ` − ${num(tot.credit)}` : ''}${tot.debtCash ? ` + ${num(tot.debtCash)}` : ''} = ${num(tot.cashOnHand)}`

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
          <KpiCard label={t('cashflow.takings')} value={tzs(tot.total)} icon={Banknote} accent="navy" />
          <KpiCard label={t('nav.expenses')} value={tzs(tot.expenseTotal)} icon={Wallet} accent="red" />
          <KpiCard label={t('cashflow.bank')} value={tzs(tot.bank)} icon={Landmark} accent="sky" />
          <KpiCard label={t('cashflow.lipaNamba')} value={tzs(tot.lipaNamba)} icon={Smartphone} accent="violet" />
          <KpiCard label={t('cashflow.remaining')} value={tzs(tot.cashOnHand)} icon={HandCoins} accent="green" />
        </div>
      )}

      <Card className="min-w-0">
        <CardHeader tone="navy" title={t('cashflow.weekTable')} subtitle={`${where} · ${rangeLabel}`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-line bg-slate-100/80 text-left text-[12px] font-semibold text-slate-700">
                <SnTh />
                <th className="px-5 py-2.5">{t('common.date')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.takings')}</th>
                <th className="px-3 py-2.5 text-right">{t('nav.expenses')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.bank')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.lipaNamba')}</th>
                <th className="px-3 py-2.5 text-right">{t('money2.credit')}</th>
                <th className="px-3 py-2.5 text-right">{t('money2.debtPaid')}</th>
                <th className="px-3 py-2.5 text-right">{t('closing.cashOnHand')}</th>
                <th className="px-3 py-2.5 text-right">{t('closing.keptInSafe')}</th>
                <th className="px-5 py-2.5 text-right">{t('closing.deposited')}</th>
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
                          <span className="text-right">
                            <span className="tabular block font-medium text-red-600">{num(r.expenseTotal)}</span>
                            {r.safeExpenseTotal > 0 && <span className="tabular block text-[11px] text-amber-700">{t('expenses.plusSafe', { amount: num(r.safeExpenseTotal) })}</span>}
                          </span>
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
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap text-amber-700">{r.credit ? num(r.credit) : !future && <span className="text-slate-300">—</span>}</td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap text-emerald-700">
                      {r.debtPaid ? (
                        <span title={t('money2.debtSplit', { cash: num(r.debtCash), bank: num(r.debtBank), lipa: num(r.debtMobile) })}>
                          {num(r.debtPaid)}
                          <span className="block text-[10.5px] font-normal text-slate-400">{t('money2.debtSplit', { cash: num(r.debtCash), bank: num(r.debtBank), lipa: num(r.debtMobile) })}</span>
                        </span>
                      ) : (
                        !future && <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="tabular px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{future ? '' : num(r.cashOnHand)}</td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap">
                      {future ? (
                        ''
                      ) : weekCustody[i].closed ? (
                        <span className="font-medium text-amber-800">{num(weekCustody[i].kept)}</span>
                      ) : !r.total && !r.expenses.length ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <span className="text-xs text-slate-400">{t('cashflow.notClosed')}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {future ? (
                        ''
                      ) : weekCustody[i].closed ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <span className="tabular font-medium text-sky-800">{num(weekCustody[i].deposited)}</span>
                          {weekCustody[i].slips.map((c) =>
                            receiptBtn(
                              c.depositSlipUrl,
                              `${t('closing.viewSlip')} · ${L.branch(c.branchId)?.name} · ${fmtDate(`${c.day}T12:00:00`)}`,
                              branchId ? t('closing.slipShort') : (L.branch(c.branchId)?.name ?? t('closing.slipShort')),
                            ),
                          )}
                        </span>
                      ) : !r.total && !r.expenses.length ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <span className="text-xs text-slate-400">{t('cashflow.notClosed')}</span>
                      )}
                    </td>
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
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-amber-700">{num(tot.credit)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-emerald-700">{num(tot.debtPaid)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-navy-900">{num(tot.cashOnHand)}</td>
                <td className="tabular px-3 py-3 text-right whitespace-nowrap text-amber-800">{num(keptTot)}</td>
                <td className="tabular px-5 py-3 text-right whitespace-nowrap text-sky-800">{num(depositedTot)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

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
              <thead className="bg-slate-100/80 text-left text-[12px] font-semibold text-slate-700">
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
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span>
                          {e.code}
                          {e.payee ? ` · ${e.payee}` : ''}
                          {e.note ? ` · ${e.note}` : ''}
                        </span>
                        <PaidFromPill from={e.paidFrom} />
                        {receiptBtn(e.receiptUrl, `${t('closing.receiptPhoto')} · ${e.code}`)}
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
                    {viewing.safeExpenseTotal ? t('expenses.totalFromCash') : t('closing.totalExpenses')}
                  </td>
                  <td className="tabular px-3 py-2 text-right text-red-600">{num(viewing.expenseTotal)}</td>
                </tr>
                {viewing.safeExpenseTotal > 0 && (
                  <tr className="bg-amber-50/70 font-semibold">
                    <td colSpan={branchId ? 2 : 3} className="px-3 py-2 text-amber-900">
                      {t('expenses.totalFromSafe')}
                    </td>
                    <td className="tabular px-3 py-2 text-right text-amber-800">{num(viewing.safeExpenseTotal)}</td>
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
        </Modal>
      )}
      {receiptViewer}
    </div>
  )
}
