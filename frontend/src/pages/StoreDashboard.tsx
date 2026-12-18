import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, ArrowRight, Boxes, Package, PackageCheck, PackageX, Plus, Search, TriangleAlert, Warehouse, BadgeDollarSign } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button, Input, Select } from '@/components/ui/primitives'
import { Panel, Pill, StatTile, pt } from '@/components/ui/Panel'
import { DataTable, SnTd, SnTh, type Column } from '@/components/ui/DataTable'
import { StockBadge, StoreTypeTag, TransferBadge, stockState, useLookups, NoBranchesYet, type StockState } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { loc } from '@/i18n'
import { cn, fmtDate, num, tzs } from '@/lib/utils'
import { stockFigures, type Product } from '@/data/types'
import { AddQuantityModal } from '@/components/AddQuantityModal'

type Row = { p: Product; qty: number; transferred: number; sold: number; initial: number; min: number; state: StockState }

/** Store staff: one table, the stock held in their store. Nothing else. */
export default function StoreDashboard() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const stock = useData((s) => s.stock)
  const transfers = useData((s) => s.transfers)
  const navigate = useNavigate()
  const products = useData((s) => s.products)
  const categories = useData((s) => s.categories)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'all' | StockState>('all')
  const [adding, setAdding] = useState<Product | null>(null)
  const canAdd = abilities.manageProducts(user.role) && canWrite(user, 'inventory')

  const rows: Row[] = useMemo(() => {
    const here = new Map(stock.filter((s) => s.branchId === scope).map((s) => [s.productId, s]))
    return products.map((p) => {
      const f = stockFigures(here.get(p.id))
      const min = branchMin(p, scope ?? undefined)
      return { p, qty: f.remaining, transferred: f.transferred, sold: f.sold, initial: f.initial, min, state: stockState(f.remaining, min) }
    })
  }, [stock, products, scope])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter((r) => (!s || r.p.name.toLowerCase().includes(s) || r.p.sku.toLowerCase().includes(s)) && (status === 'all' || r.state === status))
  }, [rows, q, status])

  const kpi = useMemo(
    () => ({
      units: rows.reduce((a, r) => a + r.qty, 0),
      value: rows.reduce((a, r) => a + r.qty * r.p.buyPrice, 0),
      sellValue: rows.reduce((a, r) => a + r.qty * r.p.sellPrice, 0),
      low: rows.filter((r) => r.state === 'low').length,
      out: rows.filter((r) => r.state === 'out').length,
    }),
    [rows],
  )

  if (!scope) return <NoBranchesYet />
  const branch = L.branch(scope)

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: t('inventory.name'),
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.p.name}</p>
          <p className="text-[11.5px] text-slate-400">{loc(L.unit(r.p.unitId)?.name)}</p>
        </div>
      ),
      sortValue: (r) => r.p.name,
    },
    { key: 'cat', header: t('inventory.category'), render: (r) => loc(L.category(r.p.categoryId)?.name), sortValue: (r) => loc(L.category(r.p.categoryId)?.name), hideBelow: 'wide' },
    { key: 'initial', header: t('stock.initial'), render: (r) => <span className="tabular text-slate-700">{num(r.initial)}</span>, sortValue: (r) => r.initial, align: 'right', hideBelow: 'sm' },
    {
      key: 'transferred',
      header: t('stock.transferred'),
      render: (r) => <span className="tabular text-slate-700">{r.transferred ? num(r.transferred) : '—'}</span>,
      sortValue: (r) => r.transferred,
      align: 'right',
      hideBelow: 'sm',
    },
    { key: 'sold', header: t('stock.sold'), render: (r) => <span className="tabular text-slate-700">{num(r.sold)}</span>, sortValue: (r) => r.sold, align: 'right', hideBelow: 'sm' },
    {
      key: 'qty',
      header: t('stock.remaining'),
      render: (r) => (
        <div className="flex flex-col items-end">
          <span className={cn('font-semibold', r.state === 'out' ? 'text-red-600' : r.state === 'low' ? 'text-amber-700' : 'text-slate-900')}>{num(r.qty)}</span>
        </div>
      ),
      sortValue: (r) => r.qty,
      align: 'right',
    },
    { key: 'status', header: t('common.status'), render: (r) => <StockBadge state={r.state} />, sortValue: (r) => ({ out: 0, low: 1, in: 2 })[r.state], hideBelow: 'sm' },
    ...(canAdd
      ? [
          {
            key: 'actions',
            header: t('common.actions'),
            align: 'right' as const,
            render: (r: Row) => (
              <Button size="sm" variant="outline" icon={Plus} title={t('stock.addQty')} aria-label={t('stock.addQty')} onClick={() => setAdding(r.p)}>
                <span className="hidden min-[1700px]:inline">{t('stock.addQty')}</span>
              </Button>
            ),
          },
        ]
      : []),
  ]

  const recent = transfers
    .filter((x) => x.fromBranchId === scope || x.toBranchId === scope)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
  const reorder = rows
    .filter((r) => r.state !== 'in')
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 6)

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-teal-600 text-white shadow-md">
          <Warehouse className="size-6" />
        </span>
        <div>
          <h1 className="flex flex-wrap items-center gap-2.5 text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">
            {t('dashboard.storeTitle', { branch: branch?.name ?? '' })}
            {branch && <StoreTypeTag type={branch.type} />}
          </h1>
          <p className="text-sm text-slate-600">{t('dashboard.storeSub', { name: user.name.split(' ')[0] })}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-6">
        <StatTile tone="blue" icon={Package} label={t('inventory.totalProducts')} value={num(products.length)} foot={t('inventory.categoriesCount', { n: categories.length })} />
        <StatTile tone="violet" icon={Boxes} label={t('inventory.totalUnits')} value={num(kpi.units)} />
        <StatTile tone="teal" icon={PackageCheck} label={t('inventory.stockValueBuy')} value={tzs(kpi.value)} foot={t('inventory.atCost')} />
        <StatTile
          tone="green"
          icon={BadgeDollarSign}
          label={t('inventory.stockValueSell')}
          value={tzs(kpi.sellValue)}
          foot={t('inventory.expectedProfit', { amount: tzs(kpi.sellValue - kpi.value) })}
        />
        <StatTile tone="orange" icon={TriangleAlert} label={t('inventory.lowItems')} value={num(kpi.low)} onClick={() => setStatus('low')} />
        <StatTile tone="rose" icon={PackageX} label={t('inventory.outOfStock')} value={num(kpi.out)} onClick={() => setStatus('out')} />
      </div>

      <Panel tone="teal" icon={Boxes} title={t('dashboard.storeStock')} subtitle={branch?.name}>
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row">
          <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('inventory.searchPh')} className="sm:max-w-sm" />
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-48">
            <option value="all">{t('common.allStatuses')}</option>
            <option value="in">{t('stock.in')}</option>
            <option value="low">{t('stock.low')}</option>
            <option value="out">{t('stock.out')}</option>
          </Select>
        </div>
        <DataTable
          serial
          rows={filtered}
          columns={columns}
          rowKey={(r) => r.p.id}
          pageSize={20}
          initialSort={{ key: 'name', dir: 'asc' }}
          emptyTitle={rows.length ? t('common.noResults') : t('dashboard.storeEmpty')}
          emptyText={rows.length ? t('common.noResultsText') : undefined}
        />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          tone="orange"
          icon={ArrowLeftRight}
          title={t('dashboard.transfersPanel')}
          footer={
            <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => navigate('/transfers')}>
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
                  <th className={pt.th}>{t('common.date')}</th>
                  <th className={pt.th}>{t('dashboard.colFrom')}</th>
                  <th className={pt.th}>{t('dashboard.colTo')}</th>
                  <th className={cn(pt.th, 'text-right')}>{t('dashboard.colUnits')}</th>
                  <th className={cn(pt.th, 'text-center')}>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((x, i) => (
                  <tr key={x.id} className={pt.row}>
                    <SnTd n={i + 1} className={pt.sn} />
                    <td className={cn(pt.td, 'whitespace-nowrap text-slate-700')}>{fmtDate(x.date, { day: 'numeric', month: 'short' })}</td>
                    <td className={cn(pt.td, 'whitespace-nowrap')}>{L.branch(x.fromBranchId)?.name}</td>
                    <td className={cn(pt.td, 'whitespace-nowrap')}>{L.branch(x.toBranchId)?.name}</td>
                    <td className={cn(pt.td, pt.num)}>{num(x.items.reduce((a, i) => a + i.qty, 0))}</td>
                    <td className={cn(pt.td, 'text-center')}>
                      <TransferBadge status={x.status} />
                    </td>
                  </tr>
                ))}
                {!recent.length && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                      {t('dashboard.noTransfers')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel tone="rose" icon={TriangleAlert} title={t('dashboard.reorderPanel')} subtitle={t('dashboard.reorderSub')}>
          <table className={pt.table}>
            <thead>
              <tr className={pt.head}>
                <SnTh className={pt.sn} />
                <th className={pt.th}>{t('dashboard.colProduct')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('stock.remaining')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('dashboard.colMin')}</th>
                <th className={cn(pt.th, 'text-center')}>{t('common.status')}</th>
              </tr>
            </thead>
            <tbody>
              {reorder.map((r, i) => (
                <tr key={r.p.id} className={pt.row}>
                  <SnTd n={i + 1} className={pt.sn} />
                  <td className={cn(pt.td, 'font-medium text-slate-800')}>{r.p.name}</td>
                  <td className={cn(pt.td, pt.num, 'font-semibold', r.state === 'out' ? 'text-red-600' : 'text-amber-700')}>{num(r.qty)}</td>
                  <td className={cn(pt.td, pt.num, 'text-slate-500')}>{num(r.min)}</td>
                  <td className={cn(pt.td, 'text-center')}>{r.state === 'out' ? <Pill tone="red">{t('dashboard.pillAction')}</Pill> : <Pill tone="orange">{t('dashboard.pillReorder')}</Pill>}</td>
                </tr>
              ))}
              {!reorder.length && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    {t('dashboard.insStockOk')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>
      </div>
      {adding && <AddQuantityModal product={adding} branchId={scope} onClose={() => setAdding(null)} />}
    </div>
  )
}
