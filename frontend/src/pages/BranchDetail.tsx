import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Banknote, Boxes, Coins, MapPin, Phone, TriangleAlert, Wallet, Warehouse } from 'lucide-react'
import { Avatar, Badge, Card, CardHeader, EmptyState } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { BarList, TrendChart } from '@/components/charts'
import { ProductThumb, RoleBadge, StockBadge, stockState, useLookups } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { useBranchStats } from './Branches'
import { completed, inRange, periodRange, salesTrend, sumExpenses, topProducts } from '@/lib/analytics'
import { fmtDate, num, timeAgo, tzs, tzsCompact } from '@/lib/utils'

export default function BranchDetail() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams()
  const L = useLookups()
  const branch = useData((s) => s.branches.find((b) => b.id === id))
  const allSales = useData((s) => s.sales)
  const allExpenses = useData((s) => s.expenses)
  const stock = useData((s) => s.stock)
  const products = useData((s) => s.products)
  const users = useData((s) => s.users)
  const stats = useBranchStats()

  const sales = useMemo(() => allSales.filter((s) => s.branchId === id), [allSales, id])
  const monthSales = useMemo(() => completed(sales).filter((s) => inRange(s.date, periodRange('month'))), [sales])
  const trend = useMemo(() => salesTrend(sales, 'month'), [sales])
  const top = useMemo(() => topProducts(monthSales, 6), [monthSales])
  const expMonth = sumExpenses(allExpenses.filter((e) => e.branchId === id && inRange(e.date, periodRange('month'))))
  const low = stock
    .filter((s) => s.branchId === id)
    .map((s) => ({ ...s, p: products.find((p) => p.id === s.productId)! }))
    .filter((s) => s.qty <= branchMin(s.p, s.branchId))
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 6)

  if (!branch) return <EmptyState icon={Warehouse} title={t('common.noResults')} />
  const s = stats.get(branch.id)!
  const staff = users.filter((u) => u.branchId === branch.id)

  return (
    <div className="space-y-6">
      <button onClick={() => navigate('/branches')} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" />
        {t('nav.branches')}
      </button>

      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{branch.name}</h1>
            <Badge tone={branch.status === 'active' ? 'green' : 'neutral'}>{t(`branches.${branch.status}`)}</Badge>
            {branch.type === 'main' && (
              <Badge tone="navy" dot={false}>
                {t('branches.mainStore')}
              </Badge>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
            <span className="flex items-center gap-1">
              <MapPin className="size-4" />
              {branch.location}, {branch.region}
            </span>
            <span className="flex items-center gap-1">
              <Phone className="size-4" />
              {branch.phone}
            </span>
            <span>
              {t('branches.opened')}: {fmtDate(branch.openedAt)}
            </span>
          </p>
        </div>
        <p className="text-sm text-slate-500">
          {t('branches.dashboard')} · {t('period.month')}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label={t('branches.monthSales')} value={tzsCompact(s.month)} icon={Banknote} accent="green" delta={s.delta} foot={t('branches.vsLastMonth')} />
        <KpiCard label={t('branches.monthExpenses')} value={tzsCompact(expMonth)} icon={Wallet} accent="violet" />
        <KpiCard label={t('branches.netMonth')} value={tzsCompact(s.month - expMonth)} icon={Coins} accent="navy" />
        <KpiCard label={t('branches.stockValue')} value={tzsCompact(s.value)} icon={Boxes} accent="sky" foot={`${num(s.productCount)} ${t('common.items')}`} />
        <KpiCard label={t('branches.lowStock')} value={num(s.low)} icon={TriangleAlert} accent="orange" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader tone="blue" title={t('dashboard.trendTitle')} subtitle={t('period.month')} action={<p className="text-lg font-bold">{tzs(s.month)}</p>} />
          <div className="px-3 pb-4 pt-4">
            <TrendChart data={trend} label={t('dashboard.sales')} height={360} />
          </div>
        </Card>
        <Card>
          <CardHeader tone="violet" title={t('dashboard.topProducts')} subtitle={t('period.month')} />
          <div className="px-5 pb-5 pt-4">
            <BarList items={top.map((x) => ({ key: x.productId, label: L.product(x.productId)?.name, value: x.revenue, sub: t('dashboard.unitsSold', { n: num(x.qty) }) }))} format={tzsCompact} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader tone="teal" title={t('branches.staff')} subtitle={`${staff.length}`} />
          <ul className="divide-y divide-slate-100 px-2 pb-2 pt-4">
            {staff.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar name={u.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-slate-800">{u.name}</p>
                  <p className="text-xs text-slate-500">{u.phone}</p>
                </div>
                <RoleBadge role={u.role} />
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader
            tone="rose"
            title={t('dashboard.lowStockAlerts')}
            action={
              <Link to={`/inventory?status=low&branch=${branch.id}`} className="text-[13px] font-medium text-white underline-offset-2 hover:underline">
                {t('common.viewAll')}
              </Link>
            }
          />
          <ul className="divide-y divide-slate-100 px-2 pb-2 pt-4">
            {low.map((l) => (
              <li key={l.productId} className="flex items-center gap-3 px-3 py-2.5">
                <ProductThumb product={l.p} size="sm" />
                <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{l.p.name}</p>
                <span className="tabular text-sm font-semibold">{num(l.qty)}</span>
                <StockBadge state={stockState(l.qty, branchMin(l.p, l.branchId))} />
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader tone="navy" title={t('dashboard.recentSales')} />
          <ul className="divide-y divide-slate-100 px-2 pb-2 pt-4">
            {sales.slice(0, 7).map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-800">{x.receiptNo}</p>
                  <p className="truncate text-xs text-slate-500">
                    {L.customer(x.customerId)?.name ?? t('sales.walkIn')} · {timeAgo(x.date)}
                  </p>
                </div>
                <span className="tabular text-[13px] font-semibold whitespace-nowrap text-slate-900">{tzs(x.total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
