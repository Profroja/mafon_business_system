import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Boxes, Package, PackageCheck, PackageX, Plus, Search, TriangleAlert } from 'lucide-react'
import { Button, Card, Input, PageHeader, Select } from '@/components/ui/primitives'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { KpiCard } from '@/components/ui/KpiCard'
import { StockBadge, StoreTypeTag, stockState, useLookups, NoBranchesYet, type StockState } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { loc } from '@/i18n'
import { cn, num, tzsCompact } from '@/lib/utils'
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
          <p className="text-[11.5px] text-slate-400">
            <span className="font-mono">{r.p.sku}</span> · {loc(L.unit(r.p.unitId)?.name)}
          </p>
        </div>
      ),
      sortValue: (r) => r.p.name,
    },
    { key: 'cat', header: t('inventory.category'), render: (r) => loc(L.category(r.p.categoryId)?.name), sortValue: (r) => loc(L.category(r.p.categoryId)?.name), hideBelow: 'xl' },
    { key: 'initial', header: t('stock.initial'), render: (r) => <span className="tabular text-slate-700">{num(r.initial)}</span>, sortValue: (r) => r.initial, align: 'right', hideBelow: 'sm' },
    { key: 'transferred', header: t('stock.transferred'), render: (r) => <span className="tabular text-slate-700">{r.transferred ? num(r.transferred) : '—'}</span>, sortValue: (r) => r.transferred, align: 'right', hideBelow: 'sm' },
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
                <span className="hidden xl:inline">{t('stock.addQty')}</span>
              </Button>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {t('dashboard.storeTitle', { branch: branch?.name ?? '' })}
            {branch && <StoreTypeTag type={branch.type} />}
          </span>
        }
        subtitle={t('dashboard.storeSub', { name: user.name.split(' ')[0] })} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label={t('inventory.totalProducts')} value={num(products.length)} icon={Package} accent="navy" foot={t('inventory.categoriesCount', { n: categories.length })} />
        <KpiCard label={t('inventory.totalUnits')} value={num(kpi.units)} icon={Boxes} accent="sky" />
        <KpiCard label={t('inventory.stockValue')} value={tzsCompact(kpi.value)} icon={PackageCheck} accent="green" foot={t('inventory.atCost')} />
        <KpiCard label={t('inventory.lowItems')} value={num(kpi.low)} icon={TriangleAlert} accent="orange" onClick={() => setStatus('low')} />
        <KpiCard label={t('inventory.outOfStock')} value={num(kpi.out)} icon={PackageX} accent="red" onClick={() => setStatus('out')} />
      </div>

      <Card>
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
      </Card>
      {adding && <AddQuantityModal product={adding} branchId={scope} onClose={() => setAdding(null)} />}
    </div>
  )
}
