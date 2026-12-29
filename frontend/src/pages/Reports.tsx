import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Banknote, Coins, Package, Receipt, Scale, Smartphone, TrendingUp, Wallet } from 'lucide-react'
import { Card, CardHeader, PageHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { FilterSelect } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { ColumnChart, GroupedColumns, PieShare } from '@/components/charts'
import { byPurpose, useLookups } from '@/components/domain'
import { ExportMenu } from '@/components/ExportMenu'
import type { Cell, ReportDoc } from '@/lib/report'
import { useData } from '@/store/data'
import { abilities, useCurrentUser, useScopeBranch } from '@/store/session'
import { completed, inRange, monthlySeries, sumExpenses, sumSales } from '@/lib/analytics'
import type { Sale } from '@/data/types'
import { loc } from '@/i18n'
import { dayMoney, daysBetween } from '@/lib/money'
import { expensesTable } from '@/lib/moneyReports'
import { cn, fmtDate, fmtDateTime, isoDay, num, saleParts, tzs, tzsCompact } from '@/lib/utils'

type Tab = 'sales' | 'money' | 'products' | 'profit'
const TABS: { key: Tab; icon: typeof Receipt; label: string }[] = [
  { key: 'sales', icon: Receipt, label: 'reports.salesR' },
  { key: 'money', icon: Scale, label: 'reports.moneyR' },
  { key: 'products', icon: Package, label: 'reports.productR' },
  { key: 'profit', icon: Coins, label: 'reports.profitR' },
]

/** One table of the report: shown on screen and written to the download */
interface Block {
  title: string
  headers: string[]
  rows: Cell[][]
  align?: ('l' | 'r')[]
  foot?: Cell[]
}

const pctOf = (part: number, whole: number) => `${((part / (whole || 1)) * 100).toFixed(1)}%`
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0)

export default function Reports() {
  const { t } = useTranslation()
  const scope = useScopeBranch()
  const seeCosts = abilities.seeCosts(useCurrentUser()!.role) // profit needs buying prices: GM, Accountant, Auditor only
  const tabs = seeCosts ? TABS : TABS.filter((x) => x.key !== 'profit')
  const L = useLookups()
  const allSales = useData((s) => s.sales)
  const allExpenses = useData((s) => s.expenses)
  const stock = useData((s) => s.stock)
  const products = useData((s) => s.products)
  const branches = useData((s) => s.branches)
  const closings = useData((s) => s.closings)
  const allMoney = useData((s) => s.money)

  const [tab, setTab] = useState<Tab>('sales')
  const [range, setRange] = useState<RangeValue>(defaultRange('30'))
  const [branch, setBranch] = useState('all')
  const branchId = scope ?? (branch === 'all' ? null : branch)
  const bounds = rangeBounds(range)
  const many = !branchId // several branches in the report: show a Branch column

  const sales = useMemo(
    () =>
      completed(allSales)
        .filter((s) => (!branchId || s.branchId === branchId) && (!bounds || inRange(s.date, bounds)))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [allSales, branchId, range], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const expenses = useMemo(
    () => allExpenses.filter((e) => e.status === 'approved' && (!branchId || e.branchId === branchId) && (!bounds || inRange(e.date, bounds))).sort((a, b) => a.date.localeCompare(b.date)),
    [allExpenses, branchId, range], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const buy = (productId: string) => L.product(productId)?.buyPrice ?? 0
  const revenue = sumSales(sales)
  // workshop jobs (services) shown apart from goods
  const serviceIncome = sum(sales, (s) => sum(s.items, (i) => (L.product(i.productId)?.isService ? i.qty * i.price : 0)))
  const cogs = sum(sales, (s) => sum(s.items, (i) => i.qty * buy(i.productId)))
  const expTotal = sumExpenses(expenses)
  const discountOf = (s: Sale) => sum(s.items, (i) => i.qty * i.price) - s.total

  // Sold quantities per product and branch (branch merged when one branch is shown)
  const byProduct = useMemo(() => {
    const m = new Map<string, { productId: string; branchId: string; qty: number; revenue: number; cost: number }>()
    for (const s of sales)
      for (const i of s.items) {
        const k = `${i.productId}|${s.branchId}`
        const cur = m.get(k) ?? { productId: i.productId, branchId: s.branchId, qty: 0, revenue: 0, cost: 0 }
        cur.qty += i.qty
        cur.revenue += i.qty * i.price
        cur.cost += i.qty * buy(i.productId)
        m.set(k, cur)
      }
    return [...m.values()].map((v) => ({ ...v, profit: v.revenue - v.cost })).sort((a, b) => b.revenue - a.revenue)
  }, [sales]) // eslint-disable-line react-hooks/exhaustive-deps

  const rangeLabel = bounds ? `${fmtDate(bounds[0])} – ${fmtDate(bounds[1])}` : t('common.all')
  const where = (branchId ? L.branch(branchId)?.name : t('common.allBranches')) ?? ''
  const bName = (id: string) => L.branch(id)?.name ?? ''
  const pName = (id: string) => L.product(id)?.name ?? '—'
  const B = <T,>(v: T): T[] => (many ? [v] : []) // a Branch cell only when several branches are shown

  // ── Per-tab content ───────────────────────────────────────────────
  let body: ReactNode = null
  let blocks: Block[] = []
  let summary: { label: string; value: Cell }[] = []

  // Sold-products table, reused by several tabs
  const productBlock = (title: string, withProfit: boolean): Block => ({
    title,
    headers: [t('inventory.name'), ...B(t('common.branch')), t('reports.unitsSold'), t('reports.revenueCol'), ...(withProfit ? [t('reports.cogs'), t('reports.profitCol'), t('reports.margin')] : [])],
    align: ['l', ...B<'l'>('l'), 'r', 'r', ...(withProfit ? (['r', 'r', 'r'] as const) : [])],
    rows: byProduct.map((r) => [
      pName(r.productId),
      ...B(bName(r.branchId)),
      r.qty,
      r.revenue,
      ...(withProfit ? [r.cost, r.profit < 0 ? { v: r.profit, tone: 'red' as const } : r.profit, pctOf(r.profit, r.revenue)] : []),
    ]),
    foot: [
      t('common.total'),
      ...B(''),
      sum(byProduct, (r) => r.qty),
      sum(byProduct, (r) => r.revenue),
      ...(withProfit
        ? [
            sum(byProduct, (r) => r.cost),
            sum(byProduct, (r) => r.profit),
            pctOf(
              sum(byProduct, (r) => r.profit),
              sum(byProduct, (r) => r.revenue),
            ),
          ]
        : []),
    ],
  })

  if (tab === 'sales') {
    const byDay = new Map<string, { total: number; n: number }>()
    sales.forEach((s) => {
      const k = isoDay(new Date(s.date))
      const c = byDay.get(k) ?? { total: 0, n: 0 }
      c.total += s.total
      c.n++
      byDay.set(k, c)
    })
    const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    const pay = (['cash', 'mpesa', 'tigopesa', 'airtel', 'bank'] as const).map((m) => ({
      key: m,
      label: t(`payment.${m}`),
      value: sum(
        sales.flatMap((s) => saleParts(s)).filter((p) => p.method === m),
        (p) => p.amount,
      ),
    }))
    const units = sum(sales, (s) => sum(s.items, (i) => i.qty))
    const discounts = sum(sales, discountOf)

    // Every product sold, line by line
    const lines: Cell[][] = sales.flatMap((s) =>
      s.items.map((i) => [
        fmtDateTime(s.date),
        s.receiptNo,
        ...B(bName(s.branchId)),
        pName(i.productId),
        i.qty,
        i.price,
        i.qty * i.price,
        t(`payment.${s.paymentMethod}`),
        L.user(s.sellerId)?.name ?? '',
      ]),
    )
    if (discounts > 0) lines.push(['', '', ...B(''), t('closing.discount'), '', '', { v: -discounts, tone: 'red' }, '', ''])

    blocks = [
      {
        title: t('reports.salesLines'),
        headers: [
          t('common.date'),
          t('sales.receiptNo'),
          ...B(t('common.branch')),
          t('inventory.name'),
          t('closing.qty'),
          t('closing.unitPrice'),
          t('closing.amount'),
          t('sales.paymentMethod'),
          t('sales.seller'),
        ],
        align: ['l', 'l', ...B<'l'>('l'), 'l', 'r', 'r', 'r', 'l', 'l'],
        rows: lines,
        foot: [t('common.total'), '', ...B(''), '', units, '', revenue, '', ''],
      },
      productBlock(t('reports.byProductBranch'), false),
      {
        title: t('reports.byDay'),
        headers: [t('common.date'), t('reports.txCount'), t('reports.revenue')],
        align: ['l', 'r', 'r'],
        rows: days.map(([d, v]) => [fmtDate(`${d}T12:00:00`, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }), v.n, v.total]),
        foot: [t('common.total'), sales.length, revenue],
      },
      {
        title: t('reports.byPayment'),
        headers: [t('sales.paymentMethod'), t('reports.txCount'), t('common.amount'), '%'],
        align: ['l', 'r', 'r', 'r'],
        rows: pay.map((p) => [p.label, sales.filter((s) => saleParts(s).some((x) => x.method === p.key)).length, p.value, pctOf(p.value, revenue)]),
        foot: [t('common.total'), sales.length, revenue, revenue ? '100%' : ''],
      },
    ]
    summary = [
      { label: t('reports.revenue'), value: tzs(revenue) },
      ...(serviceIncome > 0
        ? [
            { label: t('reports.goodsSales'), value: tzs(revenue - serviceIncome) },
            { label: t('reports.serviceIncome'), value: tzs(serviceIncome) },
          ]
        : []),
      { label: t('reports.txCount'), value: sales.length },
      { label: t('reports.avgTicket'), value: tzs(sales.length ? revenue / sales.length : 0) },
      { label: t('reports.unitsSold'), value: units },
    ]
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <KpiCard
            label={t('reports.revenue')}
            value={tzs(revenue)}
            icon={TrendingUp}
            accent="green"
            foot={serviceIncome > 0 ? `${t('reports.goodsSales')}: ${tzsCompact(revenue - serviceIncome)} · ${t('reports.serviceIncome')}: ${tzsCompact(serviceIncome)}` : tzs(revenue)}
          />
          <KpiCard label={t('reports.txCount')} value={num(sales.length)} icon={Receipt} accent="navy" />
          <KpiCard label={t('reports.avgTicket')} value={tzsCompact(sales.length ? revenue / sales.length : 0)} icon={Coins} accent="sky" />
          <KpiCard label={t('reports.unitsSold')} value={num(units)} icon={Package} accent="violet" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader tone="blue" title={t('reports.byDay')} subtitle={rangeLabel} />
            <div className="px-3 pb-4 pt-4">
              {branchId ? (
                <ColumnChart data={days.map(([d, v]) => ({ label: fmtDate(`${d}T12:00:00`, { day: 'numeric', month: 'short' }), value: v.total }))} label={t('reports.revenue')} />
              ) : (
                <GroupedColumns
                  data={days.map(([d]) => ({
                    label: fmtDate(`${d}T12:00:00`, { day: 'numeric', month: 'short' }),
                    ...Object.fromEntries(
                      branches.map((b) => [
                        b.id,
                        sum(
                          sales.filter((s) => s.branchId === b.id && isoDay(new Date(s.date)) === d),
                          (s) => s.total,
                        ),
                      ]),
                    ),
                  }))}
                  keys={branches.map((b) => ({ key: b.id, label: b.name }))}
                  colors={['#30528a', '#00a3a3', '#e08a1e', '#8b5cf6', '#d9465f', '#2f9e44', '#64748b', '#b45309']}
                />
              )}
            </div>
          </Card>
          <Card>
            <CardHeader tone="teal" title={t('reports.byPayment')} />
            <div className="px-5 pb-5 pt-4">
              <PieShare items={pay} format={tzsCompact} emptyText={t('common.noResults')} otherLabel={t('reports.others')} />
            </div>
          </Card>
        </div>
      </>
    )
  }

  // company running costs recorded on Company Money (payroll, rent, tax…); stock purchases count through the cost of goods sold
  const COSTS = ['payroll', 'rent', 'tax', 'utilities', 'transport', 'bank_charges', 'other']
  const costs = allMoney.filter((m) => m.status === 'approved' && m.kind === 'payment' && COSTS.includes(m.category) && (!branchId || m.branchId === branchId) && (!bounds || inRange(m.date, bounds)))
  const otherTot = sum(costs, (m) => m.amount)

  if (tab === 'profit' && seeCosts) {
    const perBranch = branches
      .filter((b) => !branchId || b.id === branchId)
      .map((b) => {
        const bs = sales.filter((s) => s.branchId === b.id)
        const rev = sumSales(bs)
        const cost = sum(bs, (s) => sum(s.items, (i) => i.qty * buy(i.productId)))
        const exp = sumExpenses(expenses.filter((e) => e.branchId === b.id))
        const other = sum(
          costs.filter((m) => m.branchId === b.id),
          (m) => m.amount,
        )
        return { b, rev, cost, exp, other, gross: rev - cost, net: rev - cost - exp - other, n: bs.length, units: sum(bs, (s) => sum(s.items, (i) => i.qty)) }
      })
    {
      const gross = revenue - cogs
      const net = gross - expTotal - otherTot
      const monthly = monthlySeries(
        allSales.filter((s) => !branchId || s.branchId === branchId),
        allExpenses.filter((e) => !branchId || e.branchId === branchId),
        6,
      )
      blocks = [
        {
          title: t('reports.profitByBranch'),
          headers: [t('common.branch'), t('reports.revenue'), t('reports.cogs'), t('reports.gross'), t('nav.expenses'), t('reports.otherCosts'), t('reports.net')],
          align: ['l', 'r', 'r', 'r', 'r', 'r', 'r'],
          rows: perBranch.map((r) => [r.b.name, r.rev, r.cost, r.gross, r.exp, r.other, r.net < 0 ? { v: r.net, tone: 'red' } : r.net]),
          foot: [t('common.total'), revenue, cogs, gross, expTotal, otherTot, net < 0 ? { v: net, tone: 'red' } : net],
        },
        {
          title: t('reports.otherCostsTable'),
          headers: [t('money.type'), t('reports.txCount'), t('common.amount'), '%'],
          align: ['l', 'r', 'r', 'r'],
          rows: COSTS.map((c) => ({ c, list: costs.filter((m) => m.category === c) }))
            .filter((x) => x.list.length)
            .map((x) => [
              t(`money.cat.${x.c}`),
              x.list.length,
              sum(x.list, (m) => m.amount),
              pctOf(
                sum(x.list, (m) => m.amount),
                otherTot,
              ),
            ]),
          foot: [t('common.total'), costs.length, otherTot, otherTot ? '100%' : ''],
        },
        {
          title: t('expenses.byCategory'),
          headers: [t('expenses.category'), t('reports.txCount'), t('common.amount'), '%'],
          align: ['l', 'r', 'r', 'r'],
          rows: byPurpose(expenses, t).map((r) => [r.label, r.n, r.total, pctOf(r.total, expTotal)]),
          foot: [t('common.total'), expenses.length, expTotal, expTotal ? '100%' : ''],
        },
        productBlock(t('reports.profitByProduct'), true),
      ]
      summary = [
        { label: t('reports.revenue'), value: tzs(revenue) },
        { label: t('reports.cogs'), value: tzs(cogs) },
        { label: t('reports.gross'), value: tzs(gross) },
        { label: t('nav.expenses'), value: tzs(expTotal) },
        { label: t('reports.otherCosts'), value: tzs(otherTot) },
        { label: t('reports.net'), value: { v: tzs(net), tone: net < 0 ? 'red' : 'green' } },
        { label: t('reports.margin'), value: pctOf(net, revenue) },
      ]
      body = (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
            <KpiCard label={t('reports.revenue')} value={tzs(revenue)} icon={TrendingUp} accent="navy" />
            <KpiCard label={t('reports.cogs')} value={tzs(cogs)} icon={Package} accent="sky" />
            <KpiCard label={t('reports.gross')} value={tzs(gross)} icon={Coins} accent="green" foot={pctOf(gross, revenue)} />
            <KpiCard label={t('nav.expenses')} value={tzs(expTotal + otherTot)} icon={Wallet} accent="violet" foot={`${t('reports.otherCosts')}: ${num(otherTot)}`} />
            <KpiCard label={t('reports.net')} value={tzs(net)} icon={Coins} accent={net >= 0 ? 'green' : 'red'} foot={`${t('reports.margin')}: ${pctOf(net, revenue)}`} />
          </div>
          <Card>
            <CardHeader tone="blue" title={t('reports.salesVsExpenses')} subtitle={t('reports.lastSixMonths')} />
            <div className="px-4 pb-4 pt-4">
              <GroupedColumns
                data={monthly}
                keys={[
                  { key: 'sales', label: t('reports.revenue') },
                  { key: 'expenses', label: t('nav.expenses') },
                ]}
              />
            </div>
          </Card>
        </>
      )
    }
  }

  if (tab === 'money') {
    // every day in the range (up to today) that had money moving, for the branches shown
    const today = isoDay(new Date())
    const firstDay = bounds ? isoDay(bounds[0]) : ([...allSales.map((x) => x.date), ...allExpenses.map((x) => x.date)].map((d) => isoDay(new Date(d))).sort()[0] ?? today)
    const lastDay = bounds && isoDay(bounds[1]) < today ? isoDay(bounds[1]) : today
    const shown = branches.filter((b) => !branchId || b.id === branchId)
    const rows = daysBetween(firstDay, lastDay)
      .reverse()
      .flatMap((d) =>
        shown.map((b) => {
          const m = dayMoney(allSales, allExpenses, d, b.id)
          const c = closings.find((x) => x.branchId === b.id && x.day === d)
          return { d, b, m, c }
        }),
      )
      .filter((r) => r.m.total || r.m.expenses.length || r.m.debtPaid || r.c)
    const pick = (mine: typeof rows) => ({
      total: sum(mine, (r) => r.m.total),
      cash: sum(mine, (r) => r.m.cash),
      exp: sum(mine, (r) => r.m.expenseTotal),
      safeExp: sum(mine, (r) => r.m.safeExpenseTotal),
      bank: sum(mine, (r) => r.m.bank),
      lipa: sum(mine, (r) => r.m.lipaNamba),
      credit: sum(mine, (r) => r.m.credit),
      debtPaid: sum(mine, (r) => r.m.debtPaid),
      onHand: sum(mine, (r) => r.m.cashOnHand),
      kept: sum(mine, (r) => r.c?.keptInSafe ?? 0),
      deposited: sum(mine, (r) => r.c?.deposited ?? 0),
    })
    const tot = pick(rows)
    const perBranch = shown.map((b) => ({ b, ...pick(rows.filter((r) => r.b.id === b.id)) }))
    const notClosed = t('cashflow.notClosed')
    const red = (v: number): Cell => (v < 0 ? { v, tone: 'red' } : v)
    const exTable = expensesTable(t, L, expenses, { withBranch: many, withDate: true })
    blocks = [
      ...(many
        ? [
            {
              title: t('reports.moneyByBranch'),
              headers: [
                t('common.branch'),
                t('cashflow.takings'),
                t('reports.expCash'),
                t('cashflow.bank'),
                t('cashflow.lipaNamba'),
                t('money2.credit'),
                t('money2.debtPaid'),
                t('closing.cashOnHand'),
                t('closing.keptInSafe'),
                t('closing.deposited'),
                t('reports.expSafe'),
              ],
              align: ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'] as ('l' | 'r')[],
              rows: perBranch.map((r) => [r.b.name, r.total, r.exp, r.bank, r.lipa, r.credit, r.debtPaid, red(r.onHand), r.kept, r.deposited, r.safeExp] as Cell[]),
              foot: [t('common.total'), tot.total, tot.exp, tot.bank, tot.lipa, tot.credit, tot.debtPaid, red(tot.onHand), tot.kept, tot.deposited, tot.safeExp] as Cell[],
            },
          ]
        : []),
      {
        title: t('reports.moneyByDay'),
        headers: [
          t('common.date'),
          ...B(t('common.branch')),
          t('cashflow.takings'),
          t('reports.expCash'),
          t('cashflow.bank'),
          t('cashflow.lipaNamba'),
          t('money2.credit'),
          t('money2.debtPaid'),
          t('closing.cashOnHand'),
          t('closing.keptInSafe'),
          t('closing.deposited'),
          t('common.status'),
        ],
        align: ['l', ...B<'l'>('l'), 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'l'],
        rows: rows.map(({ d, b, m, c }) => [
          fmtDate(`${d}T12:00:00`),
          ...B(b.name),
          m.total,
          m.expenseTotal,
          m.bank,
          m.lipaNamba,
          m.credit,
          m.debtPaid,
          red(m.cashOnHand),
          c ? c.keptInSafe : notClosed,
          c ? c.deposited : notClosed,
          c ? t(c.status === 'verified' ? 'dashboard.pillVerified' : 'dashboard.pillClosed') : ({ v: t('dashboard.pillOpen'), tone: 'orange' } as Cell),
        ]),
        foot: [t('common.total'), ...B(''), tot.total, tot.exp, tot.bank, tot.lipa, tot.credit, tot.debtPaid, red(tot.onHand), tot.kept, tot.deposited, ''],
      },
      {
        title: t('debts.paymentsTitle'),
        headers: [t('common.date'), t('debts.code'), ...B(t('common.branch')), t('debts.customer'), t('debts.where'), t('debts.reference'), t('common.amount')],
        align: ['l', 'l', ...B<'l'>('l'), 'l', 'l', 'l', 'r'],
        rows: rows
          .flatMap((r) => r.m.debtPayments)
          .map((d) => {
            const s = allSales.find((x) => x.id === d.saleId)
            return [
              fmtDateTime(d.date),
              d.code,
              ...B(L.branch(d.branchId)?.name ?? ''),
              L.customer(s?.customerId ?? null)?.name ?? '',
              t(`debts.method.${d.method}`),
              d.reference || '—',
              d.amount,
            ] as Cell[]
          }),
        foot: [t('common.total'), '', ...B(''), '', '', '', tot.debtPaid],
      },
      { title: t('reports.allExpenses'), headers: exTable.headers, align: exTable.align as ('l' | 'r')[], rows: exTable.rows, foot: exTable.foot },
    ]
    summary = [
      { label: t('cashflow.takings'), value: tzs(tot.total) },
      { label: t('reports.cashSales'), value: tzs(tot.cash) },
      { label: t('cashflow.bank'), value: tzs(tot.bank) },
      { label: t('cashflow.lipaNamba'), value: tzs(tot.lipa) },
      { label: t('money2.credit'), value: tzs(tot.credit) },
      { label: t('money2.debtPaid'), value: tzs(tot.debtPaid) },
      { label: t('reports.expCash'), value: tzs(tot.exp) },
      { label: t('reports.expSafe'), value: tzs(tot.safeExp) },
      { label: t('closing.cashOnHand'), value: { v: tzs(tot.onHand), tone: tot.onHand < 0 ? 'red' : 'green' } },
      { label: t('closing.keptInSafe'), value: tzs(tot.kept) },
      { label: t('closing.deposited'), value: tzs(tot.deposited) },
    ]
    body = (
      <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <KpiCard
            label={t('cashflow.takings')}
            value={tzs(tot.total)}
            icon={TrendingUp}
            accent="navy"
            foot={`${t('reports.cashSales')}: ${num(tot.cash)}${tot.credit ? ` · ${t('money2.credit')}: ${num(tot.credit)}` : ''}${tot.debtPaid ? ` · ${t('money2.debtPaid')}: ${num(tot.debtPaid)}` : ''}`}
          />
          <KpiCard
            label={t('reports.bankLipa')}
            value={tzs(tot.bank + tot.lipa)}
            icon={Smartphone}
            accent="sky"
            foot={`${t('cashflow.bank')} ${num(tot.bank)} · ${t('cashflow.lipaNamba')} ${num(tot.lipa)}`}
          />
          <KpiCard
            label={t('nav.expenses')}
            value={tzs(tot.exp + tot.safeExp)}
            icon={Wallet}
            accent="red"
            foot={`${t('reports.expCash')} ${num(tot.exp)} · ${t('reports.expSafe')} ${num(tot.safeExp)}`}
          />
          <KpiCard
            label={t('closing.cashOnHand')}
            value={tzs(tot.onHand)}
            icon={Banknote}
            accent="green"
            foot={`${t('closing.keptInSafe')} ${num(tot.kept)} · ${t('closing.deposited')} ${num(tot.deposited)}`}
          />
        </div>
        <Card>
          <CardHeader tone="teal" title={t('reports.howPaid')} subtitle={rangeLabel} />
          <div className="px-4 pt-4 pb-4">
            <PieShare
              items={[
                { key: 'cash', label: t('payment.cash'), value: tot.cash },
                { key: 'bank', label: t('cashflow.bank'), value: tot.bank },
                { key: 'lipa', label: t('cashflow.lipaNamba'), value: tot.lipa },
                { key: 'credit', label: t('money2.credit'), value: tot.credit },
              ]}
              emptyText={t('common.noResults')}
              otherLabel={t('reports.others')}
            />
          </div>
        </Card>
      </>
    )
  }

  if (tab === 'products') {
    const sold = new Set(byProduct.map((r) => r.productId))
    const slow = products.filter((p) => !sold.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
    blocks = [
      productBlock(t('dashboard.topProducts'), seeCosts),
      {
        title: `${t('reports.slowMovers')} · ${t('reports.noSales')}`,
        headers: [t('inventory.name'), t('inventory.category'), t('stock.remaining')],
        align: ['l', 'l', 'r'],
        rows: slow.map((p) => [
          p.name,
          loc(L.category(p.categoryId)?.name),
          sum(
            stock.filter((s) => s.productId === p.id && (!branchId || s.branchId === branchId)),
            (s) => s.qty,
          ),
        ]),
      },
    ]
    summary = [
      { label: t('reports.productsSold'), value: sold.size },
      { label: t('reports.unitsSold'), value: sum(byProduct, (r) => r.qty) },
      { label: t('reports.revenue'), value: tzs(revenue) },
      ...(seeCosts ? [{ label: t('reports.profitCol'), value: tzs(sum(byProduct, (r) => r.profit)) }] : []),
    ]
  }

  // ── Download: the same tables in the report layout ──────────────────
  const tabLabel = t(TABS.find((x) => x.key === tab)!.label)
  const period = rangeLabel
  const buildDoc = (): ReportDoc => ({
    file: `mafon-${tab}-report-${isoDay(new Date())}`,
    title: tabLabel,
    subtitle: `${where} · ${period}`,
    meta: [
      { label: t('report.branch'), value: where },
      { label: t('report.period'), value: period },
    ],
    summary,
    sections: blocks.map((b) => ({ title: b.title, tables: [{ headers: b.headers, align: b.align, rows: b.rows, foot: b.foot, empty: t('common.noResults') }] })),
  })

  return (
    <div className="space-y-6">
      <PageHeader title={t('reports.title')} subtitle={t('reports.subtitle')} actions={<ExportMenu build={buildDoc} />} />

      <div className="flex gap-1 overflow-x-auto border-b border-line print:hidden">
        {tabs.map((x) => (
          <button
            key={x.key}
            onClick={() => setTab(x.key)}
            className={cn(
              '-mb-px flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-[13.5px] font-medium whitespace-nowrap transition',
              tab === x.key ? 'border-navy-800 text-navy-900' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            <x.icon className="size-4" />
            {t(x.label)}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
        <DateRangeFilter value={range} onChange={setRange} withAll dates />
        {!scope && (
          <FilterSelect value={branch} onChange={setBranch}>
            <option value="all">{t('common.allBranches')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </FilterSelect>
        )}
        <span className="text-[13px] text-slate-500">
          {where} · {rangeLabel}
        </span>
      </div>

      {body}

      {blocks.map((b) => (
        <ReportTableCard key={b.title} block={b} subtitle={`${where} · ${period}`} />
      ))}
    </div>
  )
}

/** A full table on screen: S/N, every row, totals at the bottom */
function ReportTableCard({ block, subtitle }: { block: Block; subtitle: string }) {
  const { t } = useTranslation()
  const al = (i: number) => block.align?.[i] ?? 'l'
  return (
    <Card className="min-w-0">
      <CardHeader tone="navy" title={block.title} subtitle={`${subtitle} · ${t('reports.rowCount', { count: block.rows.length })}`} />
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-[1]">
            <tr className="border-y border-line bg-slate-100/80 text-[12px] font-semibold text-slate-700">
              <th className="w-12 px-3 py-2.5 pl-5 text-left align-bottom">{t('table.serial')}</th>
              {block.headers.map((h, i) => (
                <th key={i} className={cn('px-3 py-2.5 align-bottom leading-tight last:pr-5', al(i) === 'r' ? 'min-w-20 text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {block.rows.map((r, k) => (
              <tr key={k} className="hover:bg-slate-50/60">
                <td className="tabular px-3 py-2.5 pl-5 text-slate-500">{k + 1}</td>
                {r.map((c, i) => (
                  <td key={i} className={cn('px-3 py-2.5 last:pr-5', al(i) === 'r' ? 'tabular text-right whitespace-nowrap text-slate-900' : 'min-w-24 text-slate-700', toneOf(c))}>
                    {show(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {block.foot && block.rows.length > 0 && (
            <tfoot className="sticky bottom-0">
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td className="px-3 py-2.5 pl-5" />
                {block.foot.map((c, i) => (
                  <td key={i} className={cn('px-3 py-2.5 last:pr-5', al(i) === 'r' && 'tabular text-right whitespace-nowrap', toneOf(c))}>
                    {show(c)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {block.rows.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{t('common.noResults')}</p>}
      </div>
    </Card>
  )
}

const show = (c: Cell) => {
  const v = c && typeof c === 'object' ? c.v : c
  return typeof v === 'number' ? num(v) : v
}
const toneOf = (c: Cell) => {
  const tone = c && typeof c === 'object' ? c.tone : undefined
  return tone === 'red' ? 'font-semibold text-red-600' : tone === 'orange' ? 'font-semibold text-amber-700' : tone === 'green' ? 'font-semibold text-emerald-700' : undefined
}
