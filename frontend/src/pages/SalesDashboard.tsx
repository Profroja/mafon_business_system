import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Banknote, BarChart3, Boxes, CreditCard, Plus, ReceiptText, ShoppingCart, TrendingUp } from 'lucide-react'
import { Button } from '@/components/ui/primitives'
import { Panel, StatTile, panelTint, pt } from '@/components/ui/Panel'
import { DataTable, SnTd, SnTh, type Column } from '@/components/ui/DataTable'
import { PaymentLabel, SaleStatusBadge, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { can, useCurrentUser, useScopeBranch } from '@/store/session'
import { completed, inRange, pct, periodRange, previousRange, sumSales } from '@/lib/analytics'
import type { Sale } from '@/data/types'
import { cn, fmtDate, fmtTime, num, saleParts, tzs, qtyText } from '@/lib/utils'

/** Sales staff: four summary cards and a table of today's sales. Nothing else. */
export default function SalesDashboard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const allSales = useData((s) => s.sales)

  const mine = useMemo(() => allSales.filter((s) => (!scope || s.branchId === scope) && (user.role !== 'sales' || s.sellerId === user.id)), [allSales, scope, user])
  const today = useMemo(() => mine.filter((s) => inRange(s.date, periodRange('today'))).sort((a, b) => b.date.localeCompare(a.date)), [mine])

  const k = useMemo(() => {
    const done = completed(mine)
    const doneToday = completed(today)
    return {
      today: sumSales(doneToday),
      yesterday: sumSales(done.filter((s) => inRange(s.date, previousRange('today')))),
      tx: doneToday.length,
      items: doneToday.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
      month: sumSales(done.filter((s) => inRange(s.date, periodRange('month')))),
      lastMonth: sumSales(done.filter((s) => inRange(s.date, previousRange('month')))),
    }
  }, [mine, today])

  // this week's best sellers and today's payment methods
  const side = useMemo(() => {
    const week = completed(mine).filter((s) => inRange(s.date, periodRange('week')))
    const top = new Map<string, { qty: number; revenue: number }>()
    for (const s of week)
      for (const i of s.items) {
        const c = top.get(i.productId) ?? { qty: 0, revenue: 0 }
        c.qty += i.qty
        c.revenue += i.qty * i.price
        top.set(i.productId, c)
      }
    const pay = new Map<Sale['paymentMethod'], { n: number; amount: number }>()
    for (const s of completed(today))
      for (const p of saleParts(s)) {
        const m = p.method as Sale['paymentMethod']
        const c = pay.get(m) ?? { n: 0, amount: 0 }
        c.n += 1
        c.amount += p.amount
        pay.set(m, c)
      }
    return {
      best: [...top.entries()]
        .map(([id, v]) => ({ id, ...v }))
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 5),
      pay: [...pay.entries()].map(([method, v]) => ({ method, ...v })).sort((a, b) => b.amount - a.amount),
    }
  }, [mine, today])

  const itemsText = (s: Sale) => s.items.map((i) => `${qtyText(i)} × ${L.product(i.productId)?.name ?? ''}`).join(', ')
  const firstName = user.name.split(' ')[0]
  const branchName = scope ? L.branch(scope)?.name : t('common.allBranches')

  const columns: Column<Sale>[] = [
    {
      key: 'receipt',
      header: t('sales.receiptNo'),
      render: (s) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{s.receiptNo}</p>
          <p className="text-xs text-slate-500">{fmtTime(s.date)}</p>
        </div>
      ),
      sortValue: (s) => s.date,
    },
    {
      key: 'products',
      header: t('sales.productsCol'),
      render: (s) => (
        <span className="block max-w-64 truncate text-slate-700" title={itemsText(s)}>
          {itemsText(s)}
        </span>
      ),
    },
    { key: 'customer', header: t('sales.customer'), render: (s) => L.customer(s.customerId)?.name ?? <span className="text-slate-400">{t('sales.walkIn')}</span>, hideBelow: 'md' },
    { key: 'pay', header: t('sales.paymentMethod'), render: (s) => <PaymentLabel method={s.paymentMethod} splits={s.splits} />, hideBelow: 'lg' },
    { key: 'total', header: t('common.amount'), render: (s) => <span className="font-semibold text-slate-900">{tzs(s.total)}</span>, sortValue: (s) => s.total, align: 'right' },
    { key: 'status', header: t('common.status'), render: (s) => <SaleStatusBadge status={s.status} />, hideBelow: 'sm' },
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white shadow-md">
            <ShoppingCart className="size-6" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">{t('dashboard.greeting', { name: firstName })}</h1>
            <p className="text-sm text-slate-600">
              {t('dashboard.salesDashSub')} • <span className="font-medium text-slate-800">{branchName}</span>
            </p>
          </div>
        </div>
        {can(user, 'pos') && (
          <Button icon={Plus} onClick={() => navigate('/pos')}>
            {t('dashboard.newSale')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
        <StatTile tone="green" icon={Banknote} label={t('dashboard.mySalesToday')} value={tzs(k.today)} delta={pct(k.today, k.yesterday)} foot={t('dashboard.vsYesterday')} />
        <StatTile tone="blue" icon={ReceiptText} label={t('dashboard.txToday')} value={num(k.tx)} foot={t('dashboard.receiptsIssued')} />
        <StatTile tone="violet" icon={Boxes} label={t('dashboard.itemsSoldToday')} value={num(k.items)} foot={t('dashboard.allUnits')} />
        <StatTile tone="orange" icon={TrendingUp} label={t('dashboard.mySalesMonth')} value={tzs(k.month)} delta={pct(k.month, k.lastMonth)} foot={t('dashboard.vsLastMonth')} />
      </div>

      <Panel
        tone="navy"
        icon={ReceiptText}
        title={t('dashboard.todaySales')}
        subtitle={fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        action={
          <div className="text-right">
            <p className="text-lg font-bold">{tzs(k.today)}</p>
            <p className="text-xs text-white/75">{t('dashboard.transactions', { n: num(k.tx) })}</p>
          </div>
        }
      >
        <DataTable
          rows={today}
          columns={columns}
          rowKey={(s) => s.id}
          onRowClick={(s) => navigate(`/sales?q=${encodeURIComponent(s.receiptNo)}`)}
          serial
          pageSize={15}
          emptyTitle={t('dashboard.noSalesToday')}
          emptyText={t('dashboard.noSalesTodayText')}
        />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel tone="blue" icon={BarChart3} title={t('dashboard.topSelling')} subtitle={t('reports.last7')}>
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
              {side.best.map((r, i) => (
                <tr key={r.id} className={pt.row}>
                  <SnTd n={i + 1} className={pt.sn} />
                  <td className={cn(pt.td, 'font-medium text-slate-800')}>{L.product(r.id)?.name ?? '—'}</td>
                  <td className={cn(pt.td, pt.num)}>{num(r.qty)}</td>
                  <td className={cn(pt.td, pt.num, 'font-semibold text-slate-900')}>{num(r.revenue)}</td>
                </tr>
              ))}
              {!side.best.length && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                    {t('dashboard.noSalesPeriod')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>

        <Panel tone="teal" icon={CreditCard} title={t('dashboard.payToday')} subtitle={t('period.today')}>
          <table className={pt.table}>
            <thead>
              <tr className={pt.head}>
                <SnTh className={pt.sn} />
                <th className={pt.th}>{t('sales.paymentMethod')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('dashboard.colReceipts')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('common.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {side.pay.map((r, i) => (
                <tr key={r.method} className={pt.row}>
                  <SnTd n={i + 1} className={pt.sn} />
                  <td className={pt.td}>
                    <PaymentLabel method={r.method} />
                  </td>
                  <td className={cn(pt.td, pt.num)}>{num(r.n)}</td>
                  <td className={cn(pt.td, pt.num, 'font-semibold text-slate-900')}>{num(r.amount)}</td>
                </tr>
              ))}
              {!side.pay.length && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                    {t('dashboard.noSalesToday')}
                  </td>
                </tr>
              )}
            </tbody>
            {side.pay.length > 1 && (
              <tfoot>
                <tr className={cn(pt.foot, panelTint.teal)}>
                  <td colSpan={2} className={pt.td}>
                    {t('common.total')}
                  </td>
                  <td className={cn(pt.td, pt.num)}>{num(k.tx)}</td>
                  <td className={cn(pt.td, pt.num)}>{num(k.today)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </Panel>
      </div>
    </div>
  )
}
