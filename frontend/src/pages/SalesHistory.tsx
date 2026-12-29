import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Banknote, CheckCircle2, Pencil, ReceiptText, Trash2, TrendingUp, XCircle } from 'lucide-react'
import { ReceiptText as HdrReceiptText } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, PageHeader, CardHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, TwoLine, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { ConfirmDialog, Drawer } from '@/components/ui/overlays'
import { PaymentLabel, SaleStatusBadge, useLookups } from '@/components/domain'
import { ReceiptView } from './Pos'
import { EditSaleModal } from '@/components/EditSaleModal'
import { EditHistory, EditLogPanel, ReasonDialog } from '@/components/EditLog'
import { useData, useGoodsSales } from '@/store/data'
import { abilities, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange } from '@/lib/analytics'
import type { PaymentMethod, Sale } from '@/data/types'
import { fmtDate, fmtDateTime, fmtTime, isoDay, num, saleParts, tzs, tzsCompact, qtyText } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
import { productsSoldTable } from '@/lib/moneyReports'
import type { ReportDoc } from '@/lib/report'

export default function SalesHistory() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const [params] = useSearchParams()
  const allSales = useGoodsSales()
  const branches = useData((s) => s.branches)
  const setSaleStatus = useData((s) => s.setSaleStatus)
  const deleteSale = useData((s) => s.deleteSale)
  const editLogs = useData((s) => s.editLogs)
  const closings = useData((s) => s.closings)
  const canEdit = abilities.editRecords(user.role)

  const initialQ = params.get('q') ?? ''
  const [q, setQ] = useState(initialQ)
  const [range, setRange] = useState<RangeValue>(defaultRange(initialQ ? 'year' : '30'))
  const [branch, setBranch] = useState('all')
  const [pay, setPay] = useState('all')
  const [status, setStatus] = useState('all')
  const [selected, setSelected] = useState<Sale | null>(null)
  const [action, setAction] = useState<'complete' | 'edit' | 'delete' | null>(null)

  const filtered = useMemo(() => {
    const bounds = rangeBounds(range)
    const s = q.trim().toLowerCase()
    const b = scope ?? (branch === 'all' ? null : branch)
    return allSales.filter(
      (x) =>
        (!b || x.branchId === b) &&
        (user.role !== 'sales' || x.sellerId === user.id) &&
        (!bounds || inRange(x.date, bounds)) &&
        (pay === 'all' || x.paymentMethod === pay || saleParts(x).some((p) => p.method === pay)) &&
        (status === 'all' || x.status === status) &&
        (!s ||
          x.receiptNo.toLowerCase().includes(s) ||
          x.items.some((i) => L.product(i.productId)?.name.toLowerCase().includes(s)) ||
          (L.customer(x.customerId)?.name.toLowerCase().includes(s) ?? false) ||
          (L.user(x.sellerId)?.name.toLowerCase().includes(s) ?? false)),
    )
  }, [allSales, range, q, branch, pay, status, scope, user]) // eslint-disable-line react-hooks/exhaustive-deps

  const done = filtered.filter((x) => x.status === 'completed')
  const total = done.reduce((a, x) => a + x.total, 0)

  const itemsText = (s: Sale) => s.items.map((i) => `${qtyText(i)} × ${L.product(i.productId)?.name ?? ''}`).join(', ')

  const columns: Column<Sale>[] = [
    {
      key: 'receipt',
      header: <TwoLine text={t('sales.receiptNo')} />,
      render: (s) => <span className="font-medium text-slate-900">{s.receiptNo}</span>,
      sortValue: (s) => s.receiptNo,
    },
    {
      key: 'products',
      header: t('sales.productsCol'),
      render: (s) => (
        <span className="line-clamp-3 max-w-44 min-w-32 whitespace-normal text-slate-700" title={itemsText(s)}>
          {itemsText(s)}
        </span>
      ),
      sortValue: (s) => itemsText(s),
    },
    {
      key: 'date',
      header: t('common.date'),
      render: (s) => (
        <div>
          <p className="text-slate-800">{fmtDate(s.date)}</p>
          <p className="text-xs text-slate-400">{fmtTime(s.date)}</p>
        </div>
      ),
      sortValue: (s) => s.date,
    },
    {
      key: 'customer',
      header: t('sales.customer'),
      render: (s) => L.customer(s.customerId)?.name ?? <span className="text-slate-400">{t('sales.walkIn')}</span>,
      sortValue: (s) => L.customer(s.customerId)?.name ?? '',
      className: 'min-w-24 whitespace-normal',
    },
    { key: 'seller', header: t('sales.seller'), render: (s) => L.user(s.sellerId)?.name, hideBelow: 'wide' },
    ...(!scope
      ? [{ key: 'branch', header: t('common.branch'), render: (s: Sale) => L.branch(s.branchId)?.name, sortValue: (s: Sale) => L.branch(s.branchId)?.name ?? '', hideBelow: 'md' as const }]
      : []),
    { key: 'total', header: <TwoLine text={t('sales.totalSales')} />, render: (s) => <span className="font-semibold text-slate-900">{tzs(s.total)}</span>, sortValue: (s) => s.total, align: 'right' },
    { key: 'pay', header: <TwoLine text={t('sales.paymentMethod')} />, render: (s) => <PaymentLabel method={s.paymentMethod} splits={s.splits} />, sortValue: (s) => s.paymentMethod, hideBelow: 'sm' },
    { key: 'status', header: t('common.status'), render: (s) => <SaleStatusBadge status={s.status} />, sortValue: (s) => s.status },
  ]

  const buildDoc = (): ReportDoc => {
    const bounds = rangeBounds(range)
    const period = bounds ? `${fmtDate(bounds[0])} – ${fmtDate(bounds[1])}` : t('common.all')
    const b = scope ?? (branch === 'all' ? null : branch)
    const where = b ? (L.branch(b)?.name ?? '') : t('common.allBranches')
    const list = [...filtered].sort((x, y) => x.date.localeCompare(y.date))
    return {
      file: `mafon-sales-${isoDay(new Date())}`,
      title: t('sales.historyTitle'),
      subtitle: `${where} · ${period}`,
      meta: [{ label: t('report.branch'), value: where }, { label: t('report.period'), value: period }, ...(user.role === 'sales' ? [{ label: t('sales.seller'), value: user.name }] : [])],
      summary: [
        { label: t('sales.totalSales'), value: tzs(total) },
        { label: t('sales.count'), value: done.length },
        { label: t('sales.avgSale'), value: tzs(done.length ? total / done.length : 0) },
        { label: t('saleStatus.cancelled'), value: filtered.filter((x) => x.status === 'cancelled').length },
      ],
      sections: [
        {
          title: t('report.details'),
          tables: [
            {
              headers: [
                t('sales.receiptNo'),
                t('common.date'),
                t('sales.productsCol'),
                t('sales.customer'),
                t('sales.seller'),
                ...(b ? [] : [t('common.branch')]),
                t('sales.paymentMethod'),
                t('common.status'),
                t('sales.totalSales'),
              ],
              align: ['l', 'l', 'l', 'l', 'l', ...(b ? [] : ['l' as const]), 'l', 'l', 'r'],
              rows: list.map((s) => [
                s.receiptNo,
                fmtDateTime(s.date),
                itemsText(s),
                L.customer(s.customerId)?.name ?? t('sales.walkIn'),
                L.user(s.sellerId)?.name ?? '',
                ...(b ? [] : [L.branch(s.branchId)?.name ?? '']),
                t(`payment.${s.paymentMethod}`),
                s.status === 'completed' ? t(`saleStatus.${s.status}`) : { v: t(`saleStatus.${s.status}`), tone: s.status === 'cancelled' ? ('red' as const) : ('orange' as const) },
                s.status === 'completed' ? s.total : { v: s.total, tone: 'muted' as const },
              ]),
              foot: [t('sales.totalSales'), '', '', '', '', ...(b ? [] : ['']), '', '', total],
              empty: t('common.noResults'),
            },
          ],
        },
        { title: t('dashboard.productsSold'), tables: [productsSoldTable(t, L, done, !b)] },
      ],
    }
  }

  const saleLogs = useMemo(() => {
    const bounds = rangeBounds(range)
    const b = scope ?? (branch === 'all' ? null : branch)
    return editLogs.filter((l) => l.kind === 'sale' && (!b || l.branchId === b) && (!bounds || inRange(l.createdAt, bounds)))
  }, [editLogs, range, branch, scope])
  const live = selected ? (allSales.find((s) => s.id === selected.id) ?? selected) : null

  return (
    <div className="space-y-6">
      <PageHeader title={t('sales.historyTitle')} subtitle={t('sales.historySub')} actions={<ExportMenu build={buildDoc} />} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard label={t('sales.totalSales')} value={tzsCompact(total)} icon={Banknote} accent="green" foot={tzs(total)} />
        <KpiCard label={t('sales.count')} value={num(done.length)} icon={ReceiptText} accent="navy" />
        <KpiCard label={t('sales.avgSale')} value={tzsCompact(done.length ? total / done.length : 0)} icon={TrendingUp} accent="sky" />
        <KpiCard
          label={t('saleStatus.cancelled')}
          value={num(filtered.filter((x) => x.status === 'cancelled').length)}
          icon={XCircle}
          accent="red"
          foot={`${num(filtered.filter((x) => x.status === 'draft').length)} ${t('saleStatus.draft').toLowerCase()}`}
        />
      </div>

      <Card>
        <CardHeader tone="blue" icon={HdrReceiptText} title={t('nav.sales')} subtitle={t('reports.rowCount', { count: filtered.length })} />
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={`${t('sales.receiptNo')}, ${t('sales.productsCol').toLowerCase()}, ${t('sales.customer').toLowerCase()}…`} />
          <DateRangeFilter value={range} onChange={setRange} withAll />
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
          <FilterSelect value={pay} onChange={setPay}>
            <option value="all">
              {t('sales.paymentMethod')}: {t('common.all')}
            </option>
            {(['cash', 'mpesa', 'tigopesa', 'airtel', 'bank'] as PaymentMethod[]).map((m) => (
              <option key={m} value={m}>
                {t(`payment.${m}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={status} onChange={setStatus}>
            <option value="all">{t('common.allStatuses')}</option>
            <option value="completed">{t('saleStatus.completed')}</option>
            <option value="draft">{t('saleStatus.draft')}</option>
            <option value="cancelled">{t('saleStatus.cancelled')}</option>
          </FilterSelect>
        </Toolbar>
        <DataTable serial compact rows={filtered} columns={columns} rowKey={(s) => s.id} onRowClick={setSelected} pageSize={12} />
      </Card>

      {user.role !== 'sales' && <EditLogPanel title={t('edits.logSales')} logs={saleLogs} showBranch={!scope && branch === 'all'} />}

      {live && (
        <Drawer
          open
          onClose={() => setSelected(null)}
          title={t('sales.saleDetails')}
          subtitle={`${live.receiptNo} · ${fmtDateTime(live.date)}`}
          footer={
            <>
              {live.status === 'completed' && canEdit && (
                <>
                  <Button variant="ghost" icon={Trash2} className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setAction('delete')}>
                    {t('edits.delete')}
                  </Button>
                  <Button icon={Pencil} onClick={() => setAction('edit')}>
                    {t('edits.edit')}
                  </Button>
                </>
              )}
              {live.status === 'draft' && (
                <Button variant="success" icon={CheckCircle2} onClick={() => setAction('complete')}>
                  {t('sales.complete')}
                </Button>
              )}
            </>
          }
        >
          <div className="mb-4 flex items-center justify-between">
            <SaleStatusBadge status={live.status} />
            <PaymentLabel method={live.paymentMethod} splits={live.splits} />
          </div>
          <ReceiptView sale={live} />
          <EditHistory logs={editLogs.filter((l) => l.kind === 'sale' && l.recordId === live.id)} />
        </Drawer>
      )}

      {live && (
        <ConfirmDialog
          open={action === 'complete'}
          onClose={() => setAction(null)}
          tone="success"
          title={t('sales.completeTitle')}
          message={t('sales.completeText', { total: tzs(live.total), method: t(`payment.${live.paymentMethod}`) })}
          confirmLabel={t('sales.complete')}
          onConfirm={async () => {
            await setSaleStatus(live.id, 'completed')
            toast.success(t('sales.completed', { receipt: live.receiptNo }))
          }}
        />
      )}
      {live && action === 'edit' && <EditSaleModal sale={live} onClose={() => setAction(null)} />}
      {live && action === 'delete' && (
        <ReasonDialog
          title={t('edits.deleteSaleTitle', { receipt: live.receiptNo })}
          message={t('edits.deleteSaleText')}
          note={closings.some((c) => c.branchId === live.branchId && c.day === isoDay(new Date(live.date))) ? t('edits.closedDayNote') : undefined}
          confirmLabel={t('edits.delete')}
          onClose={() => setAction(null)}
          onConfirm={async (reason) => {
            await deleteSale(live.id, reason)
            toast.success(t('edits.saleDeleted', { receipt: live.receiptNo }))
          }}
        />
      )}
    </div>
  )
}
