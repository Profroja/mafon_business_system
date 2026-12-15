import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Banknote, Boxes, Plus, ReceiptText, TrendingUp } from 'lucide-react'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { PaymentLabel, SaleStatusBadge, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { can, useCurrentUser, useScopeBranch } from '@/store/session'
import { completed, inRange, pct, periodRange, previousRange, sumSales } from '@/lib/analytics'
import type { Sale } from '@/data/types'
import { fmtDate, fmtTime, num, tzs, tzsCompact } from '@/lib/utils'

/** Sales staff: four summary cards and a table of today's sales. Nothing else. */
export default function SalesDashboard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const allSales = useData((s) => s.sales)

  const mine = useMemo(
    () => allSales.filter((s) => (!scope || s.branchId === scope) && (user.role !== 'sales' || s.sellerId === user.id)),
    [allSales, scope, user],
  )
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

  const itemsText = (s: Sale) => s.items.map((i) => `${num(i.qty)} × ${L.product(i.productId)?.name ?? ''}`).join(', ')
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
    { key: 'pay', header: t('sales.paymentMethod'), render: (s) => <PaymentLabel method={s.paymentMethod} />, hideBelow: 'lg' },
    { key: 'total', header: t('common.amount'), render: (s) => <span className="font-semibold text-slate-900">{tzs(s.total)}</span>, sortValue: (s) => s.total, align: 'right' },
    { key: 'status', header: t('common.status'), render: (s) => <SaleStatusBadge status={s.status} />, hideBelow: 'sm' },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboard.greeting', { name: firstName })}
        subtitle={
          <>
            {t('dashboard.salesDashSub')} <span className="font-medium text-slate-700">· {branchName}</span>
          </>
        }
        actions={
          can(user, 'pos') && (
            <Button icon={Plus} onClick={() => navigate('/pos')}>
              {t('dashboard.newSale')}
            </Button>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard label={t('dashboard.mySalesToday')} value={tzsCompact(k.today)} icon={Banknote} accent="green" delta={pct(k.today, k.yesterday)} foot={t('dashboard.vsYesterday')} />
        <KpiCard label={t('dashboard.txToday')} value={num(k.tx)} icon={ReceiptText} accent="sky" foot={t('dashboard.receiptsIssued')} />
        <KpiCard label={t('dashboard.itemsSoldToday')} value={num(k.items)} icon={Boxes} accent="violet" foot={t('dashboard.allUnits')} />
        <KpiCard label={t('dashboard.mySalesMonth')} value={tzsCompact(k.month)} icon={TrendingUp} accent="navy" delta={pct(k.month, k.lastMonth)} foot={t('dashboard.vsLastMonth')} />
      </div>

      <Card>
        <CardHeader
          title={t('dashboard.todaySales')}
          subtitle={fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          action={
            <div className="text-right">
              <p className="text-lg font-semibold text-slate-900">{tzs(k.today)}</p>
              <p className="text-xs text-slate-500">{t('dashboard.transactions', { n: num(k.tx) })}</p>
            </div>
          }
        />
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
      </Card>
    </div>
  )
}
