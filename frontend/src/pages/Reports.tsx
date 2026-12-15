import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Boxes, Coins, Package, PackageX, Receipt, Store, TrendingUp, Wallet } from 'lucide-react'
import { Card, CardHeader, PageHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { FilterSelect } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { ColumnChart, GroupedColumns, PieShare } from '@/components/charts'
import { byPurpose, expensePurpose, stockState, useLookups } from '@/components/domain'
import { ExportMenu } from '@/components/ExportMenu'
import type { Cell, ReportDoc } from '@/lib/report'
import { useData, branchMin } from '@/store/data'
import { useScopeBranch } from '@/store/session'
import { completed, inRange, monthlySeries, sumExpenses, sumSales } from '@/lib/analytics'
import { stockFigures, type Sale } from '@/data/types'
import { loc } from '@/i18n'
import { cn, fmtDate, fmtDateTime, isoDay, num, tzs, tzsCompact } from '@/lib/utils'

type Tab = 'sales' | 'stock' | 'expenses' | 'branches' | 'products' | 'profit'
const TABS: { key: Tab; icon: typeof Receipt; label: string }[] = [
  { key: 'sales', icon: Receipt, label: 'reports.salesR' },
  { key: 'stock', icon: Boxes, label: 'reports.stockR' },
  { key: 'expenses', icon: Wallet, label: 'reports.expenseR' },
  { key: 'branches', icon: Store, label: 'reports.branchR' },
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
  const L = useLookups()
  const allSales = useData((s) => s.sales)
  const allExpenses = useData((s) => s.expenses)
  const stock = useData((s) => s.stock)
  const products = useData((s) => s.products)
  const categories = useData((s) => s.categories)
  const branches = useData((s) => s.branches)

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
  const pSku = (id: string) => L.product(id)?.sku ?? ''
  const B = <T,>(v: T): T[] => (many ? [v] : []) // a Branch cell only when several branches are shown

  // ── Per-tab content ───────────────────────────────────────────────
  let body: ReactNode = null
  let blocks: Block[] = []
  let summary: { label: string; value: Cell }[] = []

  // Sold-products table, reused by several tabs
  const productBlock = (title: string, withProfit: boolean): Block => ({
    title,
    headers: [
      t('inventory.name'),
      'SKU',
      ...B(t('common.branch')),
      t('reports.unitsSold'),
      t('reports.revenueCol'),
      ...(withProfit ? [t('reports.cogs'), t('reports.profitCol'), t('reports.margin')] : []),
    ],
    align: ['l', 'l', ...B<'l'>('l'), 'r', 'r', ...(withProfit ? (['r', 'r', 'r'] as const) : [])],
    rows: byProduct.map((r) => [
      pName(r.productId),
      pSku(r.productId),
      ...B(bName(r.branchId)),
      r.qty,
      r.revenue,
      ...(withProfit ? [r.cost, r.profit < 0 ? { v: r.profit, tone: 'red' as const } : r.profit, pctOf(r.profit, r.revenue)] : []),
    ]),
    foot: [
      t('common.total'),
      '',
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
    const pay = (['cash', 'mpesa', 'tigopesa', 'airtel', 'bank'] as const).map((m) => ({ key: m, label: t(`payment.${m}`), value: sumSales(sales.filter((s) => s.paymentMethod === m)) }))
    const units = sum(sales, (s) => sum(s.items, (i) => i.qty))
    const discounts = sum(sales, discountOf)

    // Every product sold, line by line
    const lines: Cell[][] = sales.flatMap((s) =>
      s.items.map((i) => [
        fmtDateTime(s.date),
        s.receiptNo,
        ...B(bName(s.branchId)),
        pName(i.productId),
        pSku(i.productId),
        i.qty,
        i.price,
        i.qty * i.price,
        t(`payment.${s.paymentMethod}`),
        L.user(s.sellerId)?.name ?? '',
      ]),
    )
    if (discounts > 0) lines.push(['', '', ...B(''), t('closing.discount'), '', '', '', { v: -discounts, tone: 'red' }, '', ''])

    blocks = [
      {
        title: t('reports.salesLines'),
        headers: [
          t('common.date'),
          t('sales.receiptNo'),
          ...B(t('common.branch')),
          t('inventory.name'),
          'SKU',
          t('closing.qty'),
          t('closing.unitPrice'),
          t('closing.amount'),
          t('sales.paymentMethod'),
          t('sales.seller'),
        ],
        align: ['l', 'l', ...B<'l'>('l'), 'l', 'l', 'r', 'r', 'r', 'l', 'l'],
        rows: lines,
        foot: [t('common.total'), '', ...B(''), '', '', units, '', revenue, '', ''],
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
        rows: pay.map((p) => [p.label, sales.filter((s) => s.paymentMethod === p.key).length, p.value, pctOf(p.value, revenue)]),
        foot: [t('common.total'), sales.length, revenue, revenue ? '100%' : ''],
      },
    ]
    summary = [
      { label: t('reports.revenue'), value: tzs(revenue) },
      { label: t('reports.txCount'), value: sales.length },
      { label: t('reports.avgTicket'), value: tzs(sales.length ? revenue / sales.length : 0) },
      { label: t('reports.unitsSold'), value: units },
    ]
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <KpiCard label={t('reports.revenue')} value={tzsCompact(revenue)} icon={TrendingUp} accent="green" foot={tzs(revenue)} />
          <KpiCard label={t('reports.txCount')} value={num(sales.length)} icon={Receipt} accent="navy" />
          <KpiCard label={t('reports.avgTicket')} value={tzsCompact(sales.length ? revenue / sales.length : 0)} icon={Coins} accent="sky" />
          <KpiCard label={t('reports.unitsSold')} value={num(units)} icon={Package} accent="violet" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title={t('reports.byDay')} subtitle={rangeLabel} />
            <div className="px-3 pb-4">
              <ColumnChart data={days.map(([d, v]) => ({ label: fmtDate(`${d}T12:00:00`, { day: 'numeric', month: 'short' }), value: v.total }))} label={t('reports.revenue')} />
            </div>
          </Card>
          <Card>
            <CardHeader title={t('reports.byPayment')} />
            <div className="px-5 pb-5">
              <PieShare items={pay} format={tzsCompact} emptyText={t('common.noResults')} otherLabel={t('reports.others')} />
            </div>
          </Card>
        </div>
      </>
    )
  }

  if (tab === 'stock') {
    // Every product in every branch, nothing left out
    const lines = stock
      .filter((s) => !branchId || s.branchId === branchId)
      .map((s) => {
        const p = L.product(s.productId)
        const f = stockFigures(s)
        const min = p ? branchMin(p, s.branchId) : 0
        return { s, p, f, state: stockState(s.qty, min), value: f.remaining * (p?.buyPrice ?? 0), retail: f.remaining * (p?.sellPrice ?? 0) }
      })
      .filter((x) => x.p)
      .sort((a, b) => a.p!.name.localeCompare(b.p!.name) || bName(a.s.branchId).localeCompare(bName(b.s.branchId)))
    const total = sum(lines, (x) => x.value)
    const units = sum(lines, (x) => x.f.remaining)
    const out = lines.filter((x) => x.state === 'out').length
    const low = lines.filter((x) => x.state === 'low').length
    const byCat = categories
      .map((c) => {
        const ls = lines.filter((x) => x.p!.categoryId === c.id)
        return {
          c,
          products: new Set(ls.map((x) => x.p!.id)).size,
          units: sum(ls, (x) => x.f.remaining),
          value: sum(ls, (x) => x.value),
          retail: sum(ls, (x) => x.retail),
          out: ls.filter((x) => x.state === 'out').length,
        }
      })
      .filter((x) => x.products > 0)
      .sort((a, b) => b.value - a.value)

    blocks = [
      {
        title: t('reports.allStock'),
        headers: [
          t('inventory.name'),
          'SKU',
          t('inventory.category'),
          ...B(t('common.branch')),
          t('stock.initial'),
          t('stock.transferred'),
          t('stock.sold'),
          t('stock.remaining'),
          t('inventory.buyPrice'),
          t('inventory.sellPrice'),
          t('inventory.stockValue'),
          t('common.status'),
        ],
        align: ['l', 'l', 'l', ...B<'l'>('l'), 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'l'],
        rows: lines.map((x) => [
          x.p!.name,
          x.p!.sku,
          loc(L.category(x.p!.categoryId)?.name),
          ...B(bName(x.s.branchId)),
          x.f.initial,
          x.f.transferred,
          x.f.sold,
          x.state === 'out' ? { v: x.f.remaining, tone: 'red' } : x.state === 'low' ? { v: x.f.remaining, tone: 'orange' } : x.f.remaining,
          x.p!.buyPrice,
          x.p!.sellPrice,
          x.value,
          x.state === 'in' ? t('stock.in') : { v: t(`stock.${x.state}`), tone: x.state === 'out' ? 'red' : 'orange' },
        ]),
        foot: [t('common.total'), '', '', ...B(''), sum(lines, (x) => x.f.initial), sum(lines, (x) => x.f.transferred), sum(lines, (x) => x.f.sold), units, '', '', total, ''],
      },
      {
        title: t('reports.stockValueByCat'),
        headers: [t('inventory.category'), t('inventory.totalProducts'), t('inventory.totalUnits'), t('inventory.stockValue'), t('reports.retailValue'), t('inventory.outOfStock')],
        align: ['l', 'r', 'r', 'r', 'r', 'r'],
        rows: byCat.map((x) => [loc(x.c.name), x.products, x.units, x.value, x.retail, x.out ? { v: x.out, tone: 'red' } : 0]),
        foot: [t('common.total'), sum(byCat, (x) => x.products), units, total, sum(byCat, (x) => x.retail), out],
      },
    ]
    summary = [
      { label: t('inventory.totalProducts'), value: new Set(lines.map((x) => x.p!.id)).size },
      { label: t('inventory.totalUnits'), value: units },
      { label: t('inventory.stockValue'), value: tzs(total) },
      { label: t('stock.low'), value: { v: low, tone: low ? 'orange' : undefined } },
      { label: t('inventory.outOfStock'), value: { v: out, tone: out ? 'red' : undefined } },
    ]
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <KpiCard label={t('inventory.stockValue')} value={tzsCompact(total)} icon={Boxes} accent="navy" foot={t('inventory.atCost')} />
          <KpiCard label={t('inventory.totalUnits')} value={num(units)} icon={Package} accent="sky" />
          <KpiCard label={t('stock.low')} value={num(low)} icon={TrendingUp} accent="orange" />
          <KpiCard label={t('inventory.outOfStock')} value={num(out)} icon={PackageX} accent="red" />
        </div>
        <Card>
          <CardHeader title={t('reports.stockValueByCat')} subtitle={where} />
          <div className="px-3 pb-4">
            <Columns data={byCat.filter((x) => x.value > 0).map((x) => ({ label: loc(x.c.name), value: x.value }))} label={t('inventory.stockValue')} />
          </div>
        </Card>
      </>
    )
  }

  if (tab === 'expenses') {
    const rows = byPurpose(expenses, t)
    blocks = [
      {
        title: t('reports.allExpenses'),
        headers: [t('common.date'), t('expenses.code'), t('expenses.category'), ...B(t('common.branch')), t('expenses.payee'), t('expenses.recordedBy'), t('common.amount')],
        align: ['l', 'l', 'l', ...B<'l'>('l'), 'l', 'l', 'r'],
        rows: expenses.map((e) => [fmtDate(e.date), e.code, expensePurpose(e, t), ...B(bName(e.branchId)), e.payee || '—', L.user(e.recordedBy)?.name ?? '', e.amount]),
        foot: [t('common.total'), '', '', ...B(''), '', '', expTotal],
      },
      {
        title: t('expenses.byCategory'),
        headers: [t('expenses.category'), t('reports.txCount'), t('common.amount'), '%'],
        align: ['l', 'r', 'r', 'r'],
        rows: rows.map((r) => [r.label, r.n, r.total, pctOf(r.total, expTotal)]),
        foot: [t('common.total'), expenses.length, expTotal, expTotal ? '100%' : ''],
      },
    ]
    summary = [
      { label: t('expenses.total'), value: tzs(expTotal) },
      { label: t('reports.txCount'), value: expenses.length },
      { label: t('reports.expenseRatio'), value: pctOf(expTotal, revenue) },
    ]
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
          <KpiCard label={t('expenses.total')} value={tzsCompact(expTotal)} icon={Wallet} accent="violet" foot={tzs(expTotal)} />
          <KpiCard label={t('reports.txCount')} value={num(expenses.length)} icon={Receipt} accent="navy" />
          <KpiCard label={t('reports.expenseRatio')} value={pctOf(expTotal, revenue)} icon={TrendingUp} accent="orange" />
        </div>
        <Card>
          <CardHeader title={t('expenses.byCategory')} subtitle={rangeLabel} />
          <div className="px-3 pb-4">
            <Columns data={rows.filter((r) => r.total > 0).map((r) => ({ label: r.label, value: r.total }))} label={t('common.amount')} />
          </div>
        </Card>
      </>
    )
  }

  if (tab === 'branches' || tab === 'profit') {
    const perBranch = branches
      .filter((b) => !branchId || b.id === branchId)
      .map((b) => {
        const bs = sales.filter((s) => s.branchId === b.id)
        const rev = sumSales(bs)
        const cost = sum(bs, (s) => sum(s.items, (i) => i.qty * buy(i.productId)))
        const exp = sumExpenses(expenses.filter((e) => e.branchId === b.id))
        return { b, rev, cost, exp, gross: rev - cost, net: rev - cost - exp, n: bs.length, units: sum(bs, (s) => sum(s.items, (i) => i.qty)) }
      })
    if (tab === 'branches') {
      blocks = [
        {
          title: t('reports.branchCompare'),
          headers: [t('common.branch'), t('reports.txCount'), t('reports.unitsSold'), t('reports.revenue'), t('nav.expenses'), t('reports.avgTicket')],
          align: ['l', 'r', 'r', 'r', 'r', 'r'],
          rows: perBranch.map((r) => [r.b.name, r.n, r.units, r.rev, r.exp, Math.round(r.n ? r.rev / r.n : 0)]),
          foot: [t('common.total'), sales.length, sum(perBranch, (r) => r.units), revenue, expTotal, Math.round(sales.length ? revenue / sales.length : 0)],
        },
        productBlock(t('reports.byProductBranch'), false),
      ]
      summary = [
        { label: t('reports.revenue'), value: tzs(revenue) },
        { label: t('nav.expenses'), value: tzs(expTotal) },
        { label: t('reports.txCount'), value: sales.length },
      ]
      body = (
        <Card>
          <CardHeader title={t('reports.branchCompare')} subtitle={rangeLabel} />
          <div className="px-4 pb-4">
            <GroupedColumns
              data={perBranch.map((r) => ({ label: r.b.name, sales: r.rev, expenses: r.exp }))}
              keys={[
                { key: 'sales', label: t('reports.revenue') },
                { key: 'expenses', label: t('nav.expenses') },
              ]}
            />
          </div>
        </Card>
      )
    } else {
      const gross = revenue - cogs
      const net = gross - expTotal
      const monthly = monthlySeries(
        allSales.filter((s) => !branchId || s.branchId === branchId),
        allExpenses.filter((e) => !branchId || e.branchId === branchId),
        6,
      )
      blocks = [
        {
          title: t('reports.profitByBranch'),
          headers: [t('common.branch'), t('reports.revenue'), t('reports.cogs'), t('reports.gross'), t('nav.expenses'), t('reports.net')],
          align: ['l', 'r', 'r', 'r', 'r', 'r'],
          rows: perBranch.map((r) => [r.b.name, r.rev, r.cost, r.gross, r.exp, r.net < 0 ? { v: r.net, tone: 'red' } : r.net]),
          foot: [t('common.total'), revenue, cogs, gross, expTotal, net < 0 ? { v: net, tone: 'red' } : net],
        },
        productBlock(t('reports.profitByProduct'), true),
      ]
      summary = [
        { label: t('reports.revenue'), value: tzs(revenue) },
        { label: t('reports.cogs'), value: tzs(cogs) },
        { label: t('reports.gross'), value: tzs(gross) },
        { label: t('nav.expenses'), value: tzs(expTotal) },
        { label: t('reports.net'), value: { v: tzs(net), tone: net < 0 ? 'red' : 'green' } },
        { label: t('reports.margin'), value: pctOf(net, revenue) },
      ]
      body = (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
            <KpiCard label={t('reports.revenue')} value={tzsCompact(revenue)} icon={TrendingUp} accent="navy" />
            <KpiCard label={t('reports.cogs')} value={tzsCompact(cogs)} icon={Package} accent="sky" />
            <KpiCard label={t('reports.gross')} value={tzsCompact(gross)} icon={Coins} accent="green" foot={pctOf(gross, revenue)} />
            <KpiCard label={t('nav.expenses')} value={tzsCompact(expTotal)} icon={Wallet} accent="violet" />
            <KpiCard label={t('reports.net')} value={tzsCompact(net)} icon={Coins} accent={net >= 0 ? 'green' : 'red'} foot={`${t('reports.margin')}: ${pctOf(net, revenue)}`} />
          </div>
          <Card>
            <CardHeader title={t('reports.salesVsExpenses')} subtitle={t('reports.lastSixMonths')} />
            <div className="px-4 pb-4">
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

  if (tab === 'products') {
    const sold = new Set(byProduct.map((r) => r.productId))
    const slow = products.filter((p) => !sold.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
    blocks = [
      productBlock(t('dashboard.topProducts'), true),
      {
        title: `${t('reports.slowMovers')} · ${t('reports.noSales')}`,
        headers: [t('inventory.name'), 'SKU', t('inventory.category'), t('stock.remaining')],
        align: ['l', 'l', 'l', 'r'],
        rows: slow.map((p) => [
          p.name,
          p.sku,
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
      { label: t('reports.profitCol'), value: tzs(sum(byProduct, (r) => r.profit)) },
    ]
  }

  // ── Download: the same tables in the report layout ──────────────────
  const tabLabel = t(TABS.find((x) => x.key === tab)!.label)
  const period = tab === 'stock' ? fmtDate(new Date()) : rangeLabel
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
        {TABS.map((x) => (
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
        {tab !== 'stock' && <DateRangeFilter value={range} onChange={setRange} withAll dates />}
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
          {where} · {tab === 'stock' ? t('period.today') : rangeLabel}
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
      <CardHeader title={block.title} subtitle={`${subtitle} · ${t('reports.rowCount', { count: block.rows.length })}`} />
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-[1]">
            <tr className="border-y border-line bg-slate-50 text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">
              <th className="w-12 px-4 py-2.5 pl-5 text-left">{t('table.serial')}</th>
              {block.headers.map((h, i) => (
                <th key={i} className={cn('px-4 py-2.5 whitespace-nowrap last:pr-5', al(i) === 'r' ? 'text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {block.rows.map((r, k) => (
              <tr key={k} className="hover:bg-slate-50/60">
                <td className="tabular px-4 py-2.5 pl-5 text-slate-500">{k + 1}</td>
                {r.map((c, i) => (
                  <td key={i} className={cn('px-4 py-2.5 whitespace-nowrap last:pr-5', al(i) === 'r' ? 'tabular text-right text-slate-900' : 'text-slate-700', toneOf(c))}>
                    {show(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {block.foot && block.rows.length > 0 && (
            <tfoot className="sticky bottom-0">
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td className="px-4 py-2.5 pl-5" />
                {block.foot.map((c, i) => (
                  <td key={i} className={cn('px-4 py-2.5 whitespace-nowrap last:pr-5', al(i) === 'r' && 'tabular text-right', toneOf(c))}>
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

/** Column chart, or a short note when there is nothing to draw */
function Columns({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const { t } = useTranslation()
  if (!data.length) return <p className="py-10 text-center text-sm text-slate-500">{t('common.noResults')}</p>
  return <ColumnChart data={data} label={label} allLabels />
}
