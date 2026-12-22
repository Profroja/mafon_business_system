import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { ChevronLeft, ChevronRight, Scale } from 'lucide-react'
import { Card, CardHeader, PageHeader, Select } from '@/components/ui/primitives'
import { Panel, Pill, panelTint, pt } from '@/components/ui/Panel'
import { NoBranchesYet, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { useScopeBranch } from '@/store/session'
import { dayMoney, daysBetween, rangeMoney, sumMoney, weekDays, type DayMoney } from '@/lib/money'
import { cn, fmtDate, isoDay, num } from '@/lib/utils'
import { useReceiptViewer } from '@/components/ReceiptViewer'
import { ExportMenu } from '@/components/ExportMenu'
import { moneySummary, weekMoneyTable } from '@/lib/moneyReports'
import type { ReportDoc } from '@/lib/report'
import type { DailyClosing as Closing } from '@/data/types'

/**
 * Dashboard for managers (anyone who can see Cash Flow): three tables only.
 *   1. Daily sales for the week, per branch and overall
 *   2. Money flow for one day, per branch and overall
 *   3. Money flow for the week, overall or for one branch
 * Money uses the same rule as the daily closing: Sales − Expenses − Bank − Lipa Namba = Cash on hand.
 */
export default function ManagerDashboard() {
  const { t } = useTranslation()
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const allBranches = useData((s) => s.branches)
  const branches = useMemo(
    () => [...allBranches].filter((b) => !scope || b.id === scope).sort((a, b) => (a.type === 'main' ? -1 : b.type === 'main' ? 1 : a.name.localeCompare(b.name))),
    [allBranches, scope],
  )
  const many = branches.length > 1
  const today = isoDay(new Date())

  // 1. daily sales
  const [salesWeek, setSalesWeek] = useState(0)
  const salesDays = weekDays(salesWeek)
  const salesGrid = useMemo(
    () => salesDays.map((d) => ({ day: d, cells: branches.map((b) => dayMoney(sales, expenses, d, b.id).total) })),
    [salesDays.join(), branches, sales, expenses], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const colTotals = branches.map((_, i) => salesGrid.reduce((a, r) => a + r.cells[i], 0))

  // 3. weekly money flow
  const [flowWeek, setFlowWeek] = useState(0)
  const [flowBranch, setFlowBranch] = useState('all')
  const flowBranchId = scope ?? (flowBranch === 'all' ? null : flowBranch)
  const flowDays = weekDays(flowWeek)
  const flowRows = useMemo(() => flowDays.map((d) => dayMoney(sales, expenses, d, flowBranchId)), [flowDays.join(), sales, expenses, flowBranchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const flowTotal = sumMoney(flowRows)

  if (!allBranches.length) return <NoBranchesYet />

  const where = scope ? L.branch(scope)?.name : t('common.allBranches')

  // The week's sales per branch and the week's money flow, as one report
  const buildDoc = (): ReportDoc => {
    const range = (d: string[]) => `${fmtDate(`${d[0]}T12:00:00`)} – ${fmtDate(`${d[6]}T12:00:00`)}`
    const past = salesGrid.filter((r) => r.day <= today)
    const flowPast = flowRows.filter((m) => m.day <= today)
    const flowWhere = flowBranchId ? (L.branch(flowBranchId)?.name ?? '') : t('common.allBranches')
    return {
      file: `mafon-daily-sales-${salesDays[0]}`,
      title: t('report.weeklyTitle'),
      subtitle: `${where} · ${range(salesDays)}`,
      meta: [
        { label: t('report.branch'), value: where ?? '' },
        { label: t('report.period'), value: range(salesDays) },
      ],
      summary: moneySummary(t, sumMoney(flowPast)),
      sections: [
        {
          title: t('dashboard.dailySales'),
          tables: [
            {
              headers: [t('common.date'), t('report.day'), ...branches.map((b) => b.name), ...(many ? [t('dashboard.overall')] : [])],
              align: ['l', 'l', ...branches.map(() => 'r' as const), ...(many ? ['r' as const] : [])],
              rows: past.map((r) => [
                fmtDate(`${r.day}T12:00:00`, { day: '2-digit', month: '2-digit', year: 'numeric' }),
                fmtDate(`${r.day}T12:00:00`, { weekday: 'long' }),
                ...r.cells,
                ...(many ? [{ v: r.cells.reduce((a, x) => a + x, 0), bold: true }] : []),
              ]),
              foot: [t('common.total'), '', ...colTotals, ...(many ? [colTotals.reduce((a, x) => a + x, 0)] : [])],
            },
          ],
        },
        { title: `${t('dashboard.weeklyMoneyFlow')} · ${flowWhere} · ${range(flowDays)}`, tables: [weekMoneyTable(t, flowPast)] },
      ],
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.dailySales')}
        subtitle={
          <>
            {t('dashboard.managerSubtitle')} <span className="font-medium text-slate-700">· {where}</span>
          </>
        }
        actions={<ExportMenu build={buildDoc} />}
      />

      {/* 1. Daily sales */}
      <Card className="min-w-0">
        <CardHeader
          tone="blue"
          className="flex-wrap"
          title={t('dashboard.dailySales')}
          subtitle={t('dashboard.dailySalesSub')}
          action={<WeekNav offset={salesWeek} onChange={setSalesWeek} days={salesDays} />}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={headRow}>
                <SnTh />
                <th className="px-5 py-2.5">{t('common.date')}</th>
                {branches.map((b) => (
                  <th key={b.id} className="px-3 py-2.5 text-right whitespace-nowrap">
                    {b.name}
                  </th>
                ))}
                {many && <th className="px-5 py-2.5 text-right">{t('dashboard.overall')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {salesGrid.map((r, i) => {
                const future = r.day > today
                const total = r.cells.reduce((a, x) => a + x, 0)
                return (
                  <tr key={r.day} className={cn(r.day === today && 'bg-navy-50/40')}>
                    <SnTd n={i + 1} />
                    <DateCell day={r.day} future={future} />
                    {r.cells.map((v, i) => (
                      <Money key={i} value={v} future={future} />
                    ))}
                    {many && <Money value={total} future={future} strong className="px-5" />}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className={footRow}>
                <td colSpan={2} className="px-5 py-3 uppercase">
                  {t('common.total')}
                </td>
                {colTotals.map((v, i) => (
                  <td key={i} className="tabular px-3 py-3 text-right whitespace-nowrap">
                    {num(v)}
                  </td>
                ))}
                {many && <td className="tabular px-5 py-3 text-right whitespace-nowrap text-navy-900">{num(colTotals.reduce((a, x) => a + x, 0))}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      {/* 2. Money flow for one day, per branch */}
      <MoneyFlowCard />

      {/* 3. Weekly money flow */}
      <Card className="min-w-0">
        <CardHeader
          tone="navy"
          className="flex-wrap"
          title={t('dashboard.weeklyMoneyFlow')}
          subtitle={t('dashboard.weeklyMoneyFlowSub')}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {!scope && many && (
                <Select value={flowBranch} onChange={(e) => setFlowBranch(e.target.value)} className="h-9 w-48 text-[13px]" aria-label={t('common.branch')}>
                  <option value="all">{t('dashboard.overallAll')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
              <WeekNav offset={flowWeek} onChange={setFlowWeek} days={flowDays} />
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={headRow}>
                <SnTh />
                <th className="px-5 py-2.5">{t('common.date')}</th>
                <MoneyHeads />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {flowRows.map((m, i) => (
                <tr key={m.day} className={cn(m.day === today && 'bg-navy-50/40')}>
                  <SnTd n={i + 1} />
                  <DateCell day={m.day} future={m.day > today} />
                  <MoneyCells m={m} future={m.day > today} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={footRow}>
                <td colSpan={2} className="px-5 py-3 uppercase">
                  {t('common.total')}
                </td>
                <MoneyCells m={flowTotal} total />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t border-line bg-navy-50/50 px-5 py-3 text-xs text-slate-500">{t('dashboard.moneyRule')}</p>
      </Card>
    </div>
  )
}

/** One day's money for each branch, with the overall total and whether the day is closed. Also shown on the managers' dashboard. */
/** With from/to (the dashboard's date filter) it adds up those days and shows no day picker of its own. */
export function MoneyFlowCard({ className, from, to }: { className?: string; from?: string; to?: string }) {
  const { t } = useTranslation()
  const L = useLookups()
  const scope = useScopeBranch()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const closings = useData((s) => s.closings)
  const allBranches = useData((s) => s.branches)
  const [slipBtn, slipViewer] = useReceiptViewer()
  const branches = useMemo(
    () => [...allBranches].filter((b) => !scope || b.id === scope).sort((a, b) => (a.type === 'main' ? -1 : b.type === 'main' ? 1 : a.name.localeCompare(b.name))),
    [allBranches, scope],
  )
  const many = branches.length > 1
  const today = isoDay(new Date())
  const [picked, setPicked] = useState(today)
  const ranged = !!(from && to)
  const day = ranged ? from! : picked
  const last = ranged ? to! : picked
  // One branch: a row per day, like the weekly Cash Flow table. Several branches: a row per branch.
  const rows = useMemo(() => {
    const custody = (cs: Closing[]) => ({
      kept: cs.reduce((a, c) => a + c.keptInSafe, 0),
      deposited: cs.reduce((a, c) => a + c.deposited, 0),
      slips: cs.filter((c) => c.deposited > 0 && c.depositSlipUrl),
    })
    if (!many) {
      const b = branches[0]
      if (!b) return []
      return daysBetween(day, last < today ? last : today).map((d) => {
        const c = closings.find((x) => x.branchId === b.id && x.day === d)
        return {
          key: d,
          day: d,
          name: fmtDate(`${d}T12:00:00`, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
          m: dayMoney(sales, expenses, d, b.id),
          status: c?.status as Status,
          closed: !!c,
          ...custody(c ? [c] : []),
        }
      })
    }
    return branches.map((b) => {
      const m = rangeMoney(sales, expenses, day, last, b.id)
      // status over the days that had sales (up to today): open if any is not closed, checked if all are checked
      const days = daysBetween(day, last < today ? last : today).filter((d) => d === day || dayMoney(sales, expenses, d, b.id).total > 0)
      const cs = days.map((d) => closings.find((c) => c.branchId === b.id && c.day === d))
      const status: Status = cs.some((c) => !c) ? undefined : cs.every((c) => c?.status === 'verified') ? 'verified' : 'submitted'
      const closed = closings.filter((c) => c.branchId === b.id && c.day >= day && c.day <= last)
      return { key: b.id, day: '', name: b.name, m, status, closed: closed.length > 0, ...custody(closed) }
    })
  }, [many, branches, sales, expenses, closings, day, last, today])
  const total = sumMoney(rows.map((r) => r.m))
  const keptTot = rows.reduce((a, r) => a + r.kept, 0)
  const depositedTot = rows.reduce((a, r) => a + r.deposited, 0)

  return (
    <Panel
      tone="navy"
      icon={Scale}
      className={className}
      title={scope ? t('dashboard.moneyFlowOf', { branch: branches[0]?.name }) : t('dashboard.moneyFlow')}
      subtitle={
        ranged ? `${fmtDate(`${day}T12:00:00`, { day: 'numeric', month: 'short' })} – ${fmtDate(`${last}T12:00:00`, { day: 'numeric', month: 'short', year: 'numeric' })}` : t('dashboard.moneyFlowSub')
      }
      action={<div className="flex flex-wrap items-center gap-2 text-white">{!ranged && <DayNav day={picked} onChange={setPicked} max={today} />}</div>}
    >
      <div className="overflow-x-auto">
        <table className={pt.table}>
          <thead>
            <tr className={pt.head}>
              <SnTh className={pt.sn} />
              <th className={pt.th}>{many ? t('common.branch') : t('common.date')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('cashflow.takings')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('nav.expenses')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('cashflow.bank')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('cashflow.lipaNamba')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('money2.credit')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('money2.debtPaid')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('closing.cashOnHand')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('closing.keptInSafe')}</th>
              <th className={cn(pt.th, 'text-right')}>{t('closing.deposited')}</th>
              <th className={cn(pt.th, 'text-center')}>{t('common.status')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className={pt.row}>
                <SnTd n={i + 1} className={pt.sn} />
                <td className={cn(pt.td, 'font-medium whitespace-nowrap text-slate-800')}>{r.name}</td>
                <td className={cn(pt.td, pt.num, 'text-slate-800')}>{num(r.m.total)}</td>
                <td className={cn(pt.td, pt.num, r.m.expenseTotal ? 'text-red-600' : 'text-slate-400')}>{num(r.m.expenseTotal)}</td>
                <td className={cn(pt.td, pt.num, 'text-slate-700')}>{num(r.m.bank)}</td>
                <td className={cn(pt.td, pt.num, 'text-slate-700')}>{num(r.m.lipaNamba)}</td>
                <td className={cn(pt.td, pt.num, r.m.credit ? 'text-amber-700' : 'text-slate-400')}>{num(r.m.credit)}</td>
                <td
                  className={cn(pt.td, pt.num, r.m.debtPaid ? 'text-emerald-700' : 'text-slate-400')}
                  title={t('money2.debtSplit', { cash: num(r.m.debtCash), bank: num(r.m.debtBank), lipa: num(r.m.debtMobile) })}
                >
                  {num(r.m.debtPaid)}
                </td>
                <td className={cn(pt.td, pt.num, 'font-semibold', r.m.cashOnHand < 0 ? 'text-red-600' : 'text-slate-900')}>{num(r.m.cashOnHand)}</td>
                <td className={cn(pt.td, pt.num)}>
                  {r.closed ? (
                    <span className={cn('font-medium', r.kept < 0 ? 'text-red-600' : 'text-amber-800')}>{num(r.kept)}</span>
                  ) : (
                    <span className="text-xs text-slate-400">{t('cashflow.notClosed')}</span>
                  )}
                </td>
                <td className={cn(pt.td, 'text-right whitespace-nowrap')}>
                  {r.closed ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <span className="tabular font-medium text-sky-800">{num(r.deposited)}</span>
                      {r.slips.map((c) =>
                        slipBtn(
                          c.depositSlipUrl,
                          `${t('closing.viewSlip')} · ${L.branch(c.branchId)?.name} · ${fmtDate(`${c.day}T12:00:00`)}`,
                          r.slips.length > 1 ? fmtDate(`${c.day}T12:00:00`, { day: '2-digit', month: '2-digit' }) : t('closing.slipShort'),
                        ),
                      )}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">{t('cashflow.notClosed')}</span>
                  )}
                </td>
                <td className={cn(pt.td, 'text-center')}>
                  <ClosingPill status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className={cn(pt.foot, panelTint.navy)}>
                <td colSpan={2} className={pt.td}>
                  {many ? t('common.allBranches') : t('common.total')}
                </td>
                <td className={cn(pt.td, pt.num)}>{num(total.total)}</td>
                <td className={cn(pt.td, pt.num, 'text-red-600')}>{num(total.expenseTotal)}</td>
                <td className={cn(pt.td, pt.num)}>{num(total.bank)}</td>
                <td className={cn(pt.td, pt.num)}>{num(total.lipaNamba)}</td>
                <td className={cn(pt.td, pt.num, 'text-amber-700')}>{num(total.credit)}</td>
                <td className={cn(pt.td, pt.num, 'text-emerald-700')}>{num(total.debtPaid)}</td>
                <td className={cn(pt.td, pt.num, 'text-navy-900')}>{num(total.cashOnHand)}</td>
                <td className={cn(pt.td, pt.num, 'text-amber-800')}>{num(keptTot)}</td>
                <td className={cn(pt.td, pt.num, 'text-sky-800')}>{num(depositedTot)}</td>
                <td className={cn(pt.td, 'text-center')}>
                  <ClosingPill status={rows.some((r) => !r.status) ? undefined : rows.every((r) => r.status === 'verified') ? 'verified' : 'submitted'} />
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {slipViewer}
    </Panel>
  )
}

type Status = 'submitted' | 'verified' | undefined

/** Short closing status: not closed (orange), closed and waiting (blue), checked (green) */
export function ClosingPill({ status }: { status?: 'submitted' | 'verified' }) {
  const { t } = useTranslation()
  if (status === 'verified') return <Pill tone="green">{t('dashboard.pillVerified')}</Pill>
  if (status === 'submitted') return <Pill tone="blue">{t('dashboard.pillClosed')}</Pill>
  return <Pill tone="orange">{t('dashboard.pillOpen')}</Pill>
}

export const headRow = 'border-y border-line bg-slate-100/80 text-left text-[12px] font-semibold whitespace-nowrap text-slate-700'
export const footRow = 'border-t-2 border-slate-200 bg-slate-50/70 font-bold text-slate-900'

export function DateCell({ day, future }: { day: string; future?: boolean }) {
  const at = `${day}T12:00:00`
  return (
    <td className="px-5 py-3 whitespace-nowrap">
      <p className={cn('font-medium', future ? 'text-slate-300' : 'text-slate-800')}>{fmtDate(at, { day: '2-digit', month: '2-digit', year: 'numeric' })}</p>
      <p className={cn('text-xs first-letter:uppercase', future ? 'text-slate-300' : 'text-slate-400')}>{fmtDate(at, { weekday: 'long' })}</p>
    </td>
  )
}

function Money({ value, future, strong, tone, className }: { value: number; future?: boolean; strong?: boolean; tone?: string; className?: string }) {
  return (
    <td className={cn('tabular px-3 py-3 text-right whitespace-nowrap', strong ? 'font-semibold text-slate-900' : 'text-slate-700', className)}>
      {future ? '' : value ? <span className={tone}>{num(value)}</span> : <span className="text-slate-300">—</span>}
    </td>
  )
}

function MoneyHeads() {
  const { t } = useTranslation()
  return (
    <>
      <th className="px-3 py-2.5 text-right">{t('cashflow.takings')}</th>
      <th className="px-3 py-2.5 text-right">{t('nav.expenses')}</th>
      <th className="px-3 py-2.5 text-right">{t('cashflow.bank')}</th>
      <th className="px-3 py-2.5 text-right">{t('cashflow.lipaNamba')}</th>
      <th className="px-3 py-2.5 text-right">{t('money2.credit')}</th>
      <th className="px-3 py-2.5 text-right">{t('money2.debtPaid')}</th>
      <th className="px-5 py-2.5 text-right">{t('closing.cashOnHand')}</th>
    </>
  )
}

function MoneyCells({ m, future, total }: { m: Pick<DayMoney, 'total' | 'expenseTotal' | 'bank' | 'lipaNamba' | 'credit' | 'debtPaid' | 'cashOnHand'>; future?: boolean; total?: boolean }) {
  if (total)
    return (
      <>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap">{num(m.total)}</td>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap text-red-600">{num(m.expenseTotal)}</td>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap">{num(m.bank)}</td>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap">{num(m.lipaNamba)}</td>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap text-amber-700">{num(m.credit)}</td>
        <td className="tabular px-3 py-3 text-right whitespace-nowrap text-emerald-700">{num(m.debtPaid)}</td>
        <td className="tabular px-5 py-3 text-right whitespace-nowrap text-navy-900">{num(m.cashOnHand)}</td>
      </>
    )
  return (
    <>
      <Money value={m.total} future={future} strong />
      <Money value={m.expenseTotal} future={future} tone="text-red-600" />
      <Money value={m.bank} future={future} />
      <Money value={m.lipaNamba} future={future} />
      <Money value={m.credit} future={future} tone="text-amber-700" />
      <Money value={m.debtPaid} future={future} tone="text-emerald-700" />
      <td className="tabular px-5 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{future ? '' : num(m.cashOnHand)}</td>
    </>
  )
}

function Stepper({ label, onPrev, onNext, nextDisabled, hint }: { label: ReactNode; onPrev: () => void; onNext: () => void; nextDisabled: boolean; hint?: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-2">
      {hint && <span className="hidden text-xs opacity-70 md:inline">{hint}</span>}
      <div className="flex items-center rounded-lg border border-line bg-white">
        <button onClick={onPrev} className="grid size-9 cursor-pointer place-items-center text-slate-500 hover:text-slate-900" aria-label={t('common.previous')}>
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-44 border-x border-line px-3 py-2 text-center text-[13px] font-medium whitespace-nowrap text-slate-800">{label}</span>
        <button
          disabled={nextDisabled}
          onClick={onNext}
          className="grid size-9 cursor-pointer place-items-center text-slate-500 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
          aria-label={t('common.next')}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  )
}

export function WeekNav({ offset, onChange, days }: { offset: number; onChange: (n: number) => void; days: string[] }) {
  const { t } = useTranslation()
  const label = `${fmtDate(`${days[0]}T12:00:00`, { day: 'numeric', month: 'short' })} – ${fmtDate(`${days[6]}T12:00:00`, { day: 'numeric', month: 'short' })}`
  return (
    <Stepper
      label={label}
      hint={offset === 0 ? t('cashflow.thisWeek') : offset === -1 ? t('cashflow.lastWeek') : undefined}
      onPrev={() => onChange(offset - 1)}
      onNext={() => onChange(offset + 1)}
      nextDisabled={offset >= 0}
    />
  )
}

export function DayNav({ day, onChange, max }: { day: string; onChange: (d: string) => void; max: string }) {
  const { t } = useTranslation()
  const shift = (n: number) => {
    const d = new Date(`${day}T12:00:00`)
    d.setDate(d.getDate() + n)
    onChange(isoDay(d))
  }
  return (
    <Stepper
      label={fmtDate(`${day}T12:00:00`, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
      hint={day === max ? t('period.today') : undefined}
      onPrev={() => shift(-1)}
      onNext={() => shift(1)}
      nextDisabled={day >= max}
    />
  )
}
