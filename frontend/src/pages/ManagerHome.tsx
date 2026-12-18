import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Boxes,
  CircleAlert,
  CircleCheck,
  Coins,
  LayoutDashboard,
  PackageCheck,
  ReceiptText,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Trophy,
  Vault,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/primitives'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { Panel, StatTile, panelTint, pt } from '@/components/ui/Panel'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { NoBranchesYet, TransferBadge, stockState, useLookups } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { abilities, can, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange } from '@/lib/analytics'
import { dayMoney, daysBetween, rangeMoney } from '@/lib/money'
import { cn, fmtDate, isoDay, num, tzs } from '@/lib/utils'
import DailyClosing from './DailyClosing'
import { MoneyFlowCard } from './ManagerDashboard'

const growth = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : undefined)

/**
 * Managers' dashboard (General Manager, branch manager, accountant, auditor):
 * six coloured stat tiles, then panels with tables — the day's money per branch, the week's money in columns,
 * branch comparison, stock overview, profit and loss, transfers, best sellers and short insights,
 * and the daily closing table at the bottom. The period filter drives the comparison, profit, transfers and best sellers.
 */
export default function ManagerHome() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const branchesAll = useData((s) => s.branches)
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const transfers = useData((s) => s.transfers)
  const closings = useData((s) => s.closings)
  const remittances = useData((s) => s.remittances)
  const seeCosts = abilities.seeCosts(user.role)
  const seeStock = can(user, 'inventory')
  const seeTransfers = can(user, 'transfers')

  const [range, setRange] = useState<RangeValue>(() => {
    const r = defaultRange('7')
    const b = rangeBounds(r)!
    return { ...r, from: isoDay(b[0]) }
  })

  const branches = useMemo(
    () => [...branchesAll].filter((b) => !scope || b.id === scope).sort((a, b) => (a.type === 'main' ? -1 : b.type === 'main' ? 1 : a.name.localeCompare(b.name))),
    [branchesAll, scope],
  )
  const inScope = (id: string) => !scope || id === scope

  // the one date filter, as yyyy-mm-dd; "all" starts at the first sale
  const span = useMemo(() => {
    const b = rangeBounds(range)
    const first = sales.reduce((a, s) => (s.date < a ? s.date : a), new Date().toISOString())
    return b ? { from: isoDay(b[0]), to: isoDay(b[1]) } : { from: isoDay(new Date(first)), to: isoDay(new Date()) }
  }, [range, sales])

  const d = useMemo(() => {
    const bounds = rangeBounds(range) ?? [new Date(`${span.from}T00:00:00`), new Date()]
    // the period before: the same number of whole days, ending the day before the start
    const n = daysBetween(span.from, span.to).length
    const prevStart = new Date(`${span.from}T00:00:00`)
    prevStart.setDate(prevStart.getDate() - n)
    const prev: [Date, Date] = [prevStart, new Date(new Date(`${span.from}T00:00:00`).getTime() - 1)]
    const buy = new Map(products.map((p) => [p.id, p.buyPrice]))
    const done = sales.filter((s) => s.status === 'completed' && inScope(s.branchId))
    const approved = expenses.filter((e) => e.status === 'approved' && inScope(e.branchId))

    // per branch, this period and the one before
    const perf = branches.map((b) => {
      const bs = done.filter((s) => s.branchId === b.id && inRange(s.date, bounds))
      const rev = bs.reduce((a, s) => a + s.total, 0)
      const cost = bs.reduce((a, s) => a + s.items.reduce((x, i) => x + i.qty * (buy.get(i.productId) ?? 0), 0), 0)
      const exp = approved.filter((e) => e.branchId === b.id && inRange(e.date, bounds)).reduce((a, e) => a + e.amount, 0)
      const before = done.filter((s) => s.branchId === b.id && inRange(s.date, prev)).reduce((a, s) => a + s.total, 0)
      return { b, rev, cost, exp, profit: rev - cost - exp, growth: growth(rev, before), before }
    })
    const sum = (f: (r: (typeof perf)[number]) => number) => perf.reduce((a, r) => a + f(r), 0)
    const rev = sum((r) => r.rev)
    const cost = sum((r) => r.cost)
    const exp = sum((r) => r.exp)
    const before = sum((r) => r.before)
    const prevCost = done.filter((s) => inRange(s.date, prev)).reduce((a, s) => a + s.items.reduce((x, i) => x + i.qty * (buy.get(i.productId) ?? 0), 0), 0)
    const prevExp = approved.filter((e) => inRange(e.date, prev)).reduce((a, e) => a + e.amount, 0)

    // the period's money, and the same for the period before
    const todayIso = isoDay(new Date())
    const money = rangeMoney(sales, expenses, span.from, span.to, scope ?? null)
    const prevExpTotal = approved.filter((e) => inRange(e.date, prev)).reduce((a, e) => a + e.amount, 0)

    // stock, per branch in scope
    const held = new Map(stock.map((s) => [`${s.branchId}:${s.productId}`, s]))
    const stockRows = branches.flatMap((b) =>
      products.map((p) => {
        const st = held.get(`${b.id}:${p.id}`)
        const qty = st ? st.qty : 0
        return { qty, value: qty * p.buyPrice, state: stockState(qty, branchMin(p, b.id)) }
      }),
    )
    const byState = (['in', 'low', 'out'] as const).map((k) => {
      const rows = stockRows.filter((r) => r.state === k)
      return { k, n: rows.length, units: rows.reduce((a, r) => a + r.qty, 0), value: rows.reduce((a, r) => a + r.value, 0) }
    })
    const units = stockRows.reduce((a, r) => a + r.qty, 0)

    // transfers in the period touching the scope
    const moves = transfers
      .filter((x) => (inScope(x.fromBranchId) || inScope(x.toBranchId)) && inRange(x.date, bounds))
      .map((x) => ({ x, units: x.items.reduce((a, i) => a + i.qty, 0), value: x.items.reduce((a, i) => a + i.qty * (buy.get(i.productId) ?? 0), 0) }))
      .sort((a, b) => b.x.date.localeCompare(a.x.date))

    // best sellers in the period
    const top = new Map<string, { qty: number; revenue: number }>()
    for (const s of done.filter((s) => inRange(s.date, bounds)))
      for (const i of s.items) {
        const c = top.get(i.productId) ?? { qty: 0, revenue: 0 }
        c.qty += i.qty
        c.revenue += i.qty * i.price
        top.set(i.productId, c)
      }
    const best = [...top.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)

    // safe at the end of the period: cash put away at closing, less cash taken out
    const safe =
      closings.filter((c) => inScope(c.branchId) && c.day <= span.to).reduce((a, c) => a + c.keptInSafe, 0) -
      remittances.filter((r) => inScope(r.branchId) && isoDay(new Date(r.date)) <= span.to).reduce((a, r) => a + r.amount, 0)
    // days in the period (before today) with sales that a branch has not closed yet
    const openDays = daysBetween(span.from, span.to)
      .filter((day) => day < todayIso)
      .reduce((n, day) => n + branches.filter((b) => dayMoney(sales, expenses, day, b.id).total > 0 && !closings.some((c) => c.branchId === b.id && c.day === day)).length, 0)

    return {
      perf,
      rev,
      cost,
      exp,
      profit: rev - cost - exp,
      prevProfit: before - prevCost - prevExp,
      prevCost,
      before,
      money,
      prevExpTotal,
      byState,
      units,
      stockValue: stockRows.reduce((a, r) => a + r.value, 0),
      moves,
      best,
      safe,
      openDays,
    }
  }, [range, span, sales, expenses, branches, products, stock, transfers, closings, remittances]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!branchesAll.length) return <NoBranchesYet />

  const where = scope ? L.branch(scope)?.name : t('common.allBranches')
  const many = branches.length > 1
  const salesGrowth = growth(d.rev, d.before)

  const insights: { icon: LucideIcon; tone: string; text: string }[] = [
    salesGrowth === undefined
      ? { icon: BarChart3, tone: 'text-blue-600', text: t('dashboard.insSales', { amount: tzs(d.rev) }) }
      : salesGrowth >= 0
        ? { icon: TrendingUp, tone: 'text-emerald-600', text: t('dashboard.insUp', { pct: salesGrowth.toFixed(0) }) }
        : { icon: TrendingDown, tone: 'text-red-600', text: t('dashboard.insDown', { pct: Math.abs(salesGrowth).toFixed(0) }) },
    d.money.cashOnHand >= 0
      ? { icon: Coins, tone: 'text-amber-500', text: t('dashboard.insCash', { amount: tzs(d.money.cashOnHand) }) }
      : { icon: CircleAlert, tone: 'text-red-600', text: t('dashboard.insCashNeg', { amount: tzs(d.money.cashOnHand) }) },
    ...(seeStock
      ? [
          d.byState[1].n + d.byState[2].n > 0
            ? {
                icon: TriangleAlert,
                tone: 'text-orange-500',
                text:
                  d.byState[1].n && d.byState[2].n
                    ? t('dashboard.insStockLow', { low: d.byState[1].n, out: d.byState[2].n })
                    : d.byState[1].n
                      ? t('dashboard.insStockLowOnly', { count: d.byState[1].n })
                      : t('dashboard.insStockOut', { count: d.byState[2].n }),
              }
            : { icon: PackageCheck, tone: 'text-emerald-600', text: t('dashboard.insStockOk') },
        ]
      : []),
    ...(d.openDays > 0 ? [{ icon: CircleAlert, tone: 'text-orange-500', text: t('dashboard.insOpenDays', { count: d.openDays }) }] : []),
    ...(seeCosts ? [{ icon: Star, tone: 'text-amber-500', text: t('dashboard.insProfit', { amount: tzs(d.profit) }) }] : []),
  ]

  return (
    <div className="space-y-5">
      {/* Header + period */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-600 text-white shadow-md">
            <LayoutDashboard className="size-6" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">{user.role === 'branch_manager' ? t('dashboard.supervisorTitle') : t('dashboard.managerTitle')}</h1>
            <p className="text-sm text-slate-600">
              {t('dashboard.managerSub')} • <span className="font-medium text-slate-800">{where}</span>
            </p>
          </div>
        </div>
        <DateRangeFilter value={range} onChange={setRange} dates />
      </div>

      {/* Stat tiles: the period's sales, expenses, what remains, net profit and the cost of the goods sold */}
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          tone="blue"
          icon={ReceiptText}
          label={t('dashboard.tileAllSales')}
          value={tzs(d.rev)}
          delta={salesGrowth}
          foot={range.key === 'today' ? t('dashboard.vsYesterday') : t('dashboard.vsPrevPeriod')}
          onClick={() => nav('/sales')}
        />
        <StatTile
          tone="orange"
          icon={Wallet}
          label={t('dashboard.tileExpenditure')}
          value={tzs(d.exp)}
          delta={growth(d.exp, d.prevExpTotal)}
          goodWhenUp={false}
          foot={range.key === 'today' ? t('dashboard.vsYesterday') : t('dashboard.vsPrevPeriod')}
          onClick={() => nav('/expenses')}
        />
        <StatTile
          tone="teal"
          icon={Vault}
          label={t('dashboard.tileRemaining')}
          value={tzs(d.rev - d.exp)}
          delta={growth(d.rev - d.exp, d.before - d.prevExpTotal)}
          foot={t('dashboard.tileRemainingFoot')}
          onClick={() => nav('/cash-flow')}
        />
        {seeCosts && (
          <StatTile
            tone="green"
            icon={TrendingUp}
            label={t('dashboard.tileProfit')}
            value={tzs(d.profit)}
            delta={growth(d.profit, d.prevProfit)}
            foot={t('dashboard.tileProfitFoot')}
            onClick={() => nav('/reports')}
          />
        )}
        {seeCosts && (
          <StatTile
            tone="violet"
            icon={Boxes}
            label={t('dashboard.tileCogs')}
            value={tzs(d.cost)}
            delta={growth(d.cost, d.prevCost)}
            goodWhenUp={false}
            foot={t('dashboard.tileCogsFoot')}
            onClick={() => nav('/reports')}
          />
        )}
      </div>

      {/* Row 1: the period's money per branch */}
      <MoneyFlowCard from={span.from} to={span.to} />

      {/* Row 2: branches, profit */}
      <div className="grid gap-5 xl:grid-cols-12">
        <Panel tone="violet" icon={Trophy} title={many ? t('dashboard.branchCompare') : t('dashboard.branchPerf')} subtitle={rangeText(range)} className="xl:col-span-8">
          <div className="overflow-x-auto">
            <table className={pt.table}>
              <thead>
                <tr className={pt.head}>
                  <SnTh className={pt.sn} />
                  <th className={pt.th}>{t('common.branch')}</th>
                  <th className={cn(pt.th, 'text-right')}>{t('dashboard.colSales')}</th>
                  <th className={cn(pt.th, 'text-right')}>{t('nav.expenses')}</th>
                  {seeCosts && <th className={cn(pt.th, 'text-right')}>{t('dashboard.colProfit')}</th>}
                  <th className={cn(pt.th, 'text-right')}>{t('dashboard.colGrowth')}</th>
                </tr>
              </thead>
              <tbody>
                {d.perf.map((r, i) => (
                  <tr key={r.b.id} className={pt.row}>
                    <SnTd n={i + 1} className={pt.sn} />
                    <td className={cn(pt.td, 'font-medium text-slate-800')}>{r.b.name}</td>
                    <td className={cn(pt.td, pt.num)}>{num(r.rev)}</td>
                    <td className={cn(pt.td, pt.num, 'text-red-600')}>{num(r.exp)}</td>
                    {seeCosts && <td className={cn(pt.td, pt.num, 'font-semibold', r.profit < 0 ? 'text-red-600' : 'text-slate-900')}>{num(r.profit)}</td>}
                    <td className={cn(pt.td, 'text-right')}>
                      <Growth v={r.growth} />
                    </td>
                  </tr>
                ))}
              </tbody>
              {many && (
                <tfoot>
                  <tr className={cn(pt.foot, panelTint.violet)}>
                    <td colSpan={2} className={pt.td}>
                      {t('common.total')}
                    </td>
                    <td className={cn(pt.td, pt.num)}>{num(d.rev)}</td>
                    <td className={cn(pt.td, pt.num, 'text-red-600')}>{num(d.exp)}</td>
                    {seeCosts && <td className={cn(pt.td, pt.num)}>{num(d.profit)}</td>}
                    <td className={cn(pt.td, 'text-right')}>
                      <Growth v={salesGrowth} />
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Panel>

        <Panel tone="green" icon={TrendingUp} title={seeCosts ? t('dashboard.pnl') : t('dashboard.periodSummary')} subtitle={rangeText(range)} className="xl:col-span-4">
          <dl className="text-[13px]">
            {(seeCosts
              ? [
                  { k: t('dashboard.pnlRevenue'), v: d.rev },
                  { k: t('dashboard.pnlCogs'), v: d.cost },
                  { k: t('dashboard.pnlGross'), v: d.rev - d.cost, strong: true },
                  { k: t('dashboard.pnlExpenses'), v: d.exp },
                ]
              : [
                  { k: t('dashboard.pnlRevenue'), v: d.rev },
                  { k: t('dashboard.pnlExpenses'), v: d.exp },
                ]
            ).map((r) => (
              <div key={r.k} className={cn('flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5', r.strong && 'bg-emerald-50 font-semibold text-emerald-900')}>
                <dt className={r.strong ? '' : 'text-slate-700'}>{r.k}</dt>
                <dd className="tabular whitespace-nowrap">{tzs(r.v)}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 bg-emerald-700 px-4 py-3 font-bold text-white sm:px-5">
              <dt>{seeCosts ? t('dashboard.pnlNet') : t('dashboard.pnlRemaining')}</dt>
              <dd className="tabular whitespace-nowrap">{tzs(seeCosts ? d.profit : d.rev - d.exp)}</dd>
            </div>
          </dl>
        </Panel>
      </div>

      {/* Row 3: transfers, best sellers, insights */}
      <div className="grid gap-5 xl:grid-cols-12">
        {seeTransfers && (
          <Panel
            tone="orange"
            icon={ArrowLeftRight}
            title={t('dashboard.transfersPanel')}
            subtitle={rangeText(range)}
            className="xl:col-span-5"
            footer={
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => nav('/transfers')}>
                {t('dashboard.allTransfers')}
                <ArrowRight className="size-4" />
              </Button>
            }
          >
            <div className="overflow-x-auto">
              <table className={pt.table}>
                <thead>
                  <tr className={pt.head}>
                    <SnTh className={pt.sn} />
                    <th className={pt.th}>{t('dashboard.colRoute')}</th>
                    <th className={cn(pt.th, 'text-right')}>{seeCosts ? t('dashboard.colValue') : t('dashboard.colUnits')}</th>
                    <th className={cn(pt.th, 'text-center')}>{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.moves.slice(0, 5).map(({ x, units, value }, i) => (
                    <tr key={x.id} className={pt.row}>
                      <SnTd n={i + 1} className={pt.sn} />
                      <td className={cn(pt.td, 'text-slate-800')}>
                        <span className="block text-[11.5px] text-slate-500">
                          {fmtDate(x.date, { day: 'numeric', month: 'short' })} · {L.branch(x.fromBranchId)?.name} →
                        </span>
                        {L.branch(x.toBranchId)?.name}
                      </td>
                      <td className={cn(pt.td, pt.num)}>{num(seeCosts ? value : units)}</td>
                      <td className={cn(pt.td, 'text-center')}>
                        <TransferBadge status={x.status} />
                      </td>
                    </tr>
                  ))}
                  {!d.moves.length && <EmptyRow cols={4} text={t('dashboard.noTransfers')} />}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        <Panel tone="blue" icon={BarChart3} title={t('dashboard.topSelling')} subtitle={rangeText(range)} className={seeTransfers ? 'xl:col-span-4' : 'xl:col-span-9'}>
          <div className="overflow-x-auto">
            <table className={pt.table}>
              <thead>
                <tr className={pt.head}>
                  <SnTh className={pt.sn} />
                  <th className={pt.th}>{t('dashboard.colProduct')}</th>
                  <th className={cn(pt.th, 'text-right')}>{t('dashboard.colQtySold')}</th>
                  <th className={cn(pt.th, 'text-right')}>{t('dashboard.colRevenue')}</th>
                </tr>
              </thead>
              <tbody>
                {d.best.slice(0, 5).map((r, i) => (
                  <tr key={r.id} className={pt.row}>
                    <SnTd n={i + 1} className={pt.sn} />
                    <td className={cn(pt.td, 'font-medium text-slate-800')}>{L.product(r.id)?.name ?? '—'}</td>
                    <td className={cn(pt.td, pt.num)}>{num(r.qty)}</td>
                    <td className={cn(pt.td, pt.num, 'font-semibold text-slate-900')}>{num(r.revenue)}</td>
                  </tr>
                ))}
                {!d.best.length && <EmptyRow cols={4} text={t('dashboard.noSalesPeriod')} />}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel tone="green" icon={Sparkles} title={t('dashboard.insights')} className="xl:col-span-3">
          <ul className="space-y-3.5 p-4 text-[13px] text-slate-800 sm:p-5">
            {insights.map((x, i) => (
              <li key={i} className="flex items-start gap-3">
                <x.icon className={cn('mt-0.5 size-5 shrink-0', x.tone)} />
                <span>{x.text}</span>
              </li>
            ))}
            {insights.length === 0 && (
              <li className="flex items-start gap-3">
                <CircleCheck className="size-5 text-emerald-600" />
                {t('dashboard.insAllGood')}
              </li>
            )}
          </ul>
        </Panel>
      </div>

      {can(user, 'closing') && <DailyClosing embedded range={span} />}
    </div>
  )

  function rangeText(r: RangeValue) {
    const b = rangeBounds(r)
    return b ? `${fmtDate(b[0], { day: 'numeric', month: 'short' })} – ${fmtDate(b[1], { day: 'numeric', month: 'short', year: 'numeric' })}` : t('common.all')
  }
}

function Growth({ v }: { v?: number }) {
  if (v === undefined) return <span className="text-slate-300">—</span>
  const up = v >= 0
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-semibold whitespace-nowrap', up ? 'text-emerald-600' : 'text-red-600')}>
      {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {Math.abs(v).toFixed(0)}%
    </span>
  )
}

function EmptyRow({ cols, text }: { cols: number; text: string }) {
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-8 text-center text-[13px] text-slate-500">
        {text}
      </td>
    </tr>
  )
}
