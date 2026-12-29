import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, Boxes, ClipboardCheck, Package, PackageCheck, PackageX, Pencil, Plus, Tag, TriangleAlert } from 'lucide-react'
import { Boxes as HdrBoxes } from 'lucide-react'
import { toast } from '@/lib/alert'
import { toastError } from '@/lib/errors'
import { AmountInput, Button, Card, PageHeader, Badge, CardHeader, Field } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, TwoLine, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { ConfirmDialog, Drawer, Modal } from '@/components/ui/overlays'
import { ProductThumb, StockBadge, stockState, useLookups, type StockState } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch, granted } from '@/store/session'
import { loc } from '@/i18n'
import { stockFigures, type PriceChange, type Product } from '@/data/types'
import { get } from '@/lib/api'
import { AddQuantityModal } from '@/components/AddQuantityModal'
import { ProductFormModal } from '@/components/ProductFormModal'
import { cn, fmtDate, fmtDateTime, isoDay, num, priceAt, tzs, tzsCompact } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
import type { ReportDoc } from '@/lib/report'

interface Row {
  key: string
  p: Product
  branchId: string
  transferred: number
  qty: number
  sold: number
  initial: number
  min: number
  state: StockState
}

export default function Inventory() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  // the storekeeper stocks every branch from the main store, so they see where each product is in all branches
  const viewScope = user.role === 'storekeeper' ? null : scope
  const L = useLookups()
  const [params] = useSearchParams()
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const branches = useData((s) => s.branches)
  const categories = useData((s) => s.categories)

  const [q, setQ] = useState(params.get('q') ?? '')
  const [cat, setCat] = useState('all')
  const [branch, setBranch] = useState(params.get('branch') ?? 'all')
  const [status, setStatus] = useState(params.get('status') ?? 'all')
  const [selected, setSelected] = useState<Product | null>(null)
  const [counting, setCounting] = useState(false)
  const [adding, setAdding] = useState<Row | null>(null)
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const services = useMemo(() => products.filter((p) => p.isService).sort((x, y) => x.name.localeCompare(y.name)), [products])

  const showCost = abilities.seeCosts(user.role)
  const showSell = abilities.seeSellPrices(user.role)
  const canPrice = abilities.setPrices(user.role)
  const [pricing, setPricing] = useState<Product | null>(null)
  const effectiveBranch = viewScope ?? (branch === 'all' ? null : branch)

  const rows: Row[] = useMemo(() => {
    const out: Row[] = []
    for (const s of stock) {
      if (effectiveBranch && s.branchId !== effectiveBranch) continue
      const p = products.find((x) => x.id === s.productId)
      if (!p) continue
      const min = branchMin(p, s.branchId)
      const f = stockFigures(s)
      out.push({ key: `${p.id}-${s.branchId}`, p, branchId: s.branchId, qty: f.remaining, transferred: f.transferred, sold: f.sold, initial: f.initial, min, state: stockState(s.qty, min) })
    }
    return out
  }, [stock, products, effectiveBranch])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter((r) => (!s || r.p.name.toLowerCase().includes(s) || r.p.sku.toLowerCase().includes(s)) && (cat === 'all' || r.p.categoryId === cat) && (status === 'all' || r.state === status))
  }, [rows, q, cat, status])

  const kpi = useMemo(() => {
    const units = rows.reduce((a, r) => a + r.qty, 0)
    const value = rows.reduce((a, r) => a + r.qty * r.p.buyPrice, 0)
    const sellValue = rows.reduce((a, r) => a + r.qty * priceAt(r.p, r.branchId), 0)
    return { units, value, sellValue, low: rows.filter((r) => r.state === 'low').length, out: rows.filter((r) => r.state === 'out').length }
  }, [rows])

  const canManage = (abilities.manageProducts(user.role) && canWrite(user, 'inventory')) || granted(user, 'inventory')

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
      className: 'min-w-32 whitespace-normal',
    },
    { key: 'cat', header: t('inventory.category'), render: (r) => loc(L.category(r.p.categoryId)?.name), sortValue: (r) => loc(L.category(r.p.categoryId)?.name), hideBelow: 'xwide' },
    ...(showCost
      ? [{ key: 'buy', header: t('inventory.buyPrice'), render: (r: Row) => tzs(r.p.buyPrice), sortValue: (r: Row) => r.p.buyPrice, align: 'right' as const, hideBelow: 'xwide' as const }]
      : []),
    ...(showSell
      ? [
          {
            key: 'sell',
            header: <TwoLine text={t('inventory.sellPrice')} />,
            render: (r: Row) => (
              <span className="font-medium text-slate-900">
                {priceAt(r.p, r.branchId) ? (
                  tzs(priceAt(r.p, r.branchId))
                ) : canPrice ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon={Tag}
                    onClick={(e) => {
                      e.stopPropagation()
                      setPricing(r.p)
                    }}
                  >
                    {t('prices.set')}
                  </Button>
                ) : (
                  <span className="text-amber-600">{t('prices.notSet')}</span>
                )}
              </span>
            ),
            sortValue: (r: Row) => priceAt(r.p, r.branchId),
            align: 'right' as const,
          },
        ]
      : []),
    {
      key: 'initial',
      header: <TwoLine text={t('stock.initial')} />,
      render: (r) => <span className="tabular text-slate-700">{num(r.initial)}</span>,
      sortValue: (r) => r.initial,
      align: 'right',
      hideBelow: 'sm',
    },
    {
      key: 'transferred',
      header: <TwoLine text={t('stock.transferred')} />,
      render: (r) => <span className="tabular text-slate-700">{r.transferred ? num(r.transferred) : '—'}</span>,
      sortValue: (r) => r.transferred,
      align: 'right',
      hideBelow: 'md',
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
    ...(showCost
      ? [
          {
            key: 'totalBuy',
            header: <TwoLine text={t('inventory.totalBuying')} />,
            render: (r: Row) => <span className="tabular text-slate-700">{num(r.qty * r.p.buyPrice)}</span>,
            sortValue: (r: Row) => r.qty * r.p.buyPrice,
            align: 'right' as const,
            hideBelow: 'md' as const,
          },
        ]
      : []),
    ...(showSell
      ? [
          {
            key: 'totalSell',
            header: <TwoLine text={t('inventory.totalSelling')} />,
            render: (r: Row) => <span className="tabular font-medium text-slate-900">{num(r.qty * priceAt(r.p, r.branchId))}</span>,
            sortValue: (r: Row) => r.qty * priceAt(r.p, r.branchId),
            align: 'right' as const,
            hideBelow: 'md' as const,
          },
        ]
      : []),
    ...(!viewScope && branch === 'all'
      ? [
          {
            key: 'branch',
            header: t('common.branch'),
            className: 'min-w-24 whitespace-normal',
            render: (r: Row) => L.branch(r.branchId)?.name,
            sortValue: (r: Row) => L.branch(r.branchId)?.name ?? '',
            hideBelow: 'md' as const,
          },
        ]
      : []),
    { key: 'status', header: t('common.status'), render: (r) => <StockBadge state={r.state} />, sortValue: (r) => ({ out: 0, low: 1, in: 2 })[r.state], hideBelow: '2xl' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">{t('common.actions')}</span>, // the button explains itself; saves width
            align: 'right' as const,
            render: (r: Row) =>
              (!scope || r.branchId === scope) && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={Plus}
                  title={t('stock.addQty')}
                  aria-label={t('stock.addQty')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setAdding(r)
                  }}
                >
                  <span className="hidden min-[2000px]:inline">{t('stock.addQty')}</span>
                </Button>
              ),
          },
        ]
      : []),
  ]

  const buildDoc = (): ReportDoc => {
    const where = effectiveBranch ? (L.branch(effectiveBranch)?.name ?? '') : t('common.allBranches')
    const showB = !effectiveBranch
    return {
      file: `mafon-stock-${isoDay(new Date())}`,
      title: t('inventory.title'),
      subtitle: `${where} · ${fmtDate(new Date())}`,
      meta: [
        { label: t('report.branch'), value: where },
        { label: t('report.day'), value: fmtDate(new Date()) },
      ],
      summary: [
        { label: t('inventory.totalProducts'), value: new Set(filtered.map((r) => r.p.id)).size },
        { label: t('inventory.totalUnits'), value: filtered.reduce((a, r) => a + r.qty, 0) },
        ...(showCost ? [{ label: t('inventory.stockValue'), value: tzs(filtered.reduce((a, r) => a + r.qty * r.p.buyPrice, 0)) }] : []),
        { label: t('stock.low'), value: { v: filtered.filter((r) => r.state === 'low').length, tone: 'orange' as const } },
        { label: t('inventory.outOfStock'), value: { v: filtered.filter((r) => r.state === 'out').length, tone: 'red' as const } },
      ],
      sections: [
        {
          title: t('report.details'),
          tables: [
            {
              headers: [
                t('inventory.name'),
                t('inventory.category'),
                ...(showB ? [t('common.branch')] : []),
                ...(showCost ? [t('inventory.buyPrice')] : []),
                ...(showSell ? [t('inventory.sellPrice')] : []),
                t('stock.initial'),
                t('stock.transferred'),
                t('stock.sold'),
                t('stock.remaining'),
                ...(showCost ? [t('inventory.totalBuying')] : []),
                ...(showSell ? [t('inventory.totalSelling')] : []),
              ],
              align: [
                'l',
                'l',
                ...(showB ? ['l' as const] : []),
                ...(showCost ? ['r' as const] : []),
                ...(showSell ? ['r' as const] : []),
                'r',
                'r',
                'r',
                'r',
                ...(showCost ? ['r' as const] : []),
                ...(showSell ? ['r' as const] : []),
              ],
              rows: filtered.map((r) => [
                r.p.name,
                loc(L.category(r.p.categoryId)?.name),
                ...(showB ? [L.branch(r.branchId)?.name ?? ''] : []),
                ...(showCost ? [r.p.buyPrice] : []),
                ...(showSell ? [priceAt(r.p, r.branchId)] : []),
                r.initial,
                r.transferred,
                r.sold,
                r.state === 'out' ? { v: r.qty, tone: 'red' as const } : r.state === 'low' ? { v: r.qty, tone: 'orange' as const } : r.qty,
                ...(showCost ? [r.qty * r.p.buyPrice] : []),
                ...(showSell ? [r.qty * priceAt(r.p, r.branchId)] : []),
              ]),
              foot: [
                t('common.total'),
                '',
                ...(showB ? [''] : []),
                ...(showCost ? [''] : []),
                ...(showSell ? [''] : []),
                filtered.reduce((a, r) => a + r.initial, 0),
                filtered.reduce((a, r) => a + r.transferred, 0),
                filtered.reduce((a, r) => a + r.sold, 0),
                filtered.reduce((a, r) => a + r.qty, 0),
                ...(showCost ? [filtered.reduce((a, r) => a + r.qty * r.p.buyPrice, 0)] : []),
                ...(showSell ? [filtered.reduce((a, r) => a + r.qty * priceAt(r.p, r.branchId), 0)] : []),
              ],
              empty: t('common.noResults'),
            },
          ],
        },
      ],
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('inventory.title')}
        subtitle={t('inventory.subtitle')}
        actions={
          <>
            {canManage && branches.length > 0 && (
              <Button variant="secondary" icon={ClipboardCheck} onClick={() => setCounting(true)}>
                {t('inventory.count')}
              </Button>
            )}
            {canWrite(user, 'transfers') && branches.length > 1 && (
              <Button variant="secondary" icon={ArrowLeftRight} onClick={() => navigate('/transfers')}>
                {t('inventory.transfer')}
              </Button>
            )}
            {canManage && (
              <Button icon={Plus} onClick={() => setEditing('new')}>
                {t('inventory.addProduct')}
              </Button>
            )}
          </>
        }
      />

      <div className={cn('grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3', ['xl:grid-cols-4', 'xl:grid-cols-5', 'xl:grid-cols-6'][(showCost ? 1 : 0) + (showSell ? 1 : 0)])}>
        <KpiCard label={t('inventory.totalProducts')} value={num(products.length)} icon={Package} accent="navy" foot={t('inventory.categoriesCount', { n: categories.length })} />
        <KpiCard label={t('inventory.totalUnits')} value={num(kpi.units)} icon={Boxes} accent="sky" />
        {showCost && <KpiCard label={t('inventory.stockValue')} value={tzsCompact(kpi.value)} icon={PackageCheck} accent="green" foot={t('inventory.atCost')} />}
        {showSell && <KpiCard label={t('inventory.stockValue')} value={tzsCompact(kpi.sellValue)} icon={Tag} accent="violet" foot={t('inventory.atSell')} />}
        <KpiCard label={t('inventory.lowItems')} value={num(kpi.low)} icon={TriangleAlert} accent="orange" onClick={() => setStatus('low')} />
        <KpiCard label={t('inventory.outOfStock')} value={num(kpi.out)} icon={PackageX} accent="red" onClick={() => setStatus('out')} />
      </div>

      <Card>
        <CardHeader tone="teal" icon={HdrBoxes} title={t('dashboard.storeStock')} subtitle={t('reports.rowCount', { count: filtered.length })} />
        <Toolbar right={<ExportMenu size="sm" build={buildDoc} />}>
          <SearchBox value={q} onChange={setQ} placeholder={t('inventory.searchPh')} />
          <FilterSelect value={cat} onChange={setCat}>
            <option value="all">{t('common.allCategories')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {loc(c.name)}
              </option>
            ))}
          </FilterSelect>
          {!viewScope && (
            <FilterSelect value={branch} onChange={setBranch}>
              <option value="all">{t('common.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </FilterSelect>
          )}
          <FilterSelect value={status} onChange={setStatus}>
            <option value="all">{t('common.allStatuses')}</option>
            <option value="in">{t('stock.in')}</option>
            <option value="low">{t('stock.low')}</option>
            <option value="out">{t('stock.out')}</option>
          </FilterSelect>
          {(q || cat !== 'all' || branch !== 'all' || status !== 'all') && (
            <button
              onClick={() => {
                setQ('')
                setCat('all')
                setBranch('all')
                setStatus('all')
              }}
              className="cursor-pointer text-[13px] font-medium text-navy-700 hover:underline"
            >
              {t('common.clear')}
            </button>
          )}
        </Toolbar>
        <DataTable
          compact
          serial
          rows={filtered}
          columns={columns}
          rowKey={(r) => r.key}
          onRowClick={(r) => setSelected(r.p)}
          pageSize={12}
          initialSort={{ key: 'name', dir: 'asc' }}
          footLabel={t('common.total')}
          foot={{
            initial: num(filtered.reduce((a, r) => a + r.initial, 0)),
            transferred: num(filtered.reduce((a, r) => a + r.transferred, 0)),
            sold: num(filtered.reduce((a, r) => a + r.sold, 0)),
            qty: num(filtered.reduce((a, r) => a + r.qty, 0)),
            totalBuy: num(filtered.reduce((a, r) => a + r.qty * r.p.buyPrice, 0)),
            totalSell: num(filtered.reduce((a, r) => a + r.qty * priceAt(r.p, r.branchId), 0)),
          }}
        />
      </Card>

      {services.length > 0 && (
        <Card className="mt-5 overflow-hidden">
          <CardHeader title={t('product.services')} subtitle={t('product.servicesSub')} icon={Package} />
          <ul className="divide-y divide-slate-100">
            {services.map((p, i) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="w-6 text-xs text-slate-400">{i + 1}</span>
                <span className="flex-1 font-medium text-slate-800">{p.name}</span>
                <span className="text-xs text-slate-500">{loc(L.category(p.categoryId)?.name)}</span>
                {canManage && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(p)} aria-label={t('common.edit')} />}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {adding && <AddQuantityModal product={adding.p} branchId={adding.branchId} onClose={() => setAdding(null)} />}
      <ProductDrawer
        product={selected}
        onClose={() => setSelected(null)}
        onEdit={(p) => {
          setSelected(null)
          setEditing(p)
        }}
        canEdit={canManage}
        showCost={showCost}
        showSell={showSell}
        onPrices={
          canPrice
            ? (p) => {
                setSelected(null)
                setPricing(p)
              }
            : undefined
        }
      />
      {pricing && <PricesModal product={pricing} onClose={() => setPricing(null)} />}
      {editing && <ProductFormModal product={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      <StockCountModal open={counting} onClose={() => setCounting(false)} defaultBranch={scope ?? (branch === 'all' ? (branches[0]?.id ?? '') : branch)} lockBranch={!!scope} />
    </div>
  )
}

function ProductDrawer({
  product,
  onClose,
  onEdit,
  onPrices,
  canEdit,
  showCost,
  showSell,
}: {
  product: Product | null
  onClose: () => void
  onEdit: (p: Product) => void
  onPrices?: (p: Product) => void
  canEdit: boolean
  showCost: boolean
  showSell: boolean
}) {
  const { t } = useTranslation()
  const L = useLookups()
  const stock = useData((s) => s.stock)
  const branches = useData((s) => s.branches)
  if (!product) return null
  const levels = branches.map((b) => {
    const f = stockFigures(stock.find((s) => s.productId === product.id && s.branchId === b.id))
    const min = branchMin(product, b.id)
    return { b, ...f, min, state: stockState(f.remaining, min) }
  })
  const sum = (k: 'initial' | 'transferred' | 'sold' | 'remaining') => levels.reduce((a, l) => a + l[k], 0)
  return (
    <Drawer
      open
      onClose={onClose}
      title={t('inventory.productDetails')}
      subtitle={product.name}
      footer={
        (canEdit || onPrices) && (
          <>
            {onPrices && (
              <Button variant={canEdit ? 'secondary' : 'primary'} icon={Tag} onClick={() => onPrices(product)}>
                {t('prices.set')}
              </Button>
            )}
            {canEdit && (
              <Button icon={Pencil} onClick={() => onEdit(product)}>
                {t('common.edit')}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex items-start gap-4">
        <ProductThumb product={product} size="lg" />
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{product.name}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone="navy" dot={false}>
              {loc(L.category(product.categoryId)?.name)}
            </Badge>
            <Badge tone="neutral" dot={false}>
              {loc(L.unit(product.unitId)?.name)}
            </Badge>
            {showCost && (
              <Badge tone="neutral" dot={false}>
                {t('inventory.buyPrice')}: {tzs(product.buyPrice)}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-[12px] text-slate-700">
              <th className="px-3 py-2.5 font-semibold">#</th>
              <th className="px-3 py-2.5 font-semibold">{t('common.branch')}</th>
              <th className="px-3 py-2.5 font-semibold text-right">{t('stock.initial')}</th>
              <th className="px-3 py-2.5 font-semibold text-right">{t('stock.transferred')}</th>
              <th className="px-3 py-2.5 font-semibold text-right">{t('stock.sold')}</th>
              <th className="px-3 py-2.5 font-semibold text-right">{t('stock.remaining')}</th>
              {showSell && <th className="px-3 py-2.5 font-semibold text-right">{t('inventory.sellPrice')}</th>}
              <th className="px-3 py-2.5 font-semibold">{t('common.status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {levels.map((l, i) => (
              <tr key={l.b.id}>
                <td className="px-3 py-2.5 text-slate-500">{i + 1}</td>
                <td className="px-3 py-2.5 font-medium text-slate-800">{l.b.name}</td>
                <td className="tabular px-3 py-2.5 text-right">{num(l.initial)}</td>
                <td className="tabular px-3 py-2.5 text-right">{num(l.transferred)}</td>
                <td className="tabular px-3 py-2.5 text-right">{num(l.sold)}</td>
                <td className="tabular px-3 py-2.5 text-right font-semibold text-slate-900">{num(l.remaining)}</td>
                {showSell && <td className="tabular px-3 py-2.5 text-right">{tzs(priceAt(product, l.b.id))}</td>}
                <td className="px-3 py-2.5">
                  <StockBadge state={l.state} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line bg-slate-50 font-semibold text-slate-900">
              <td />
              <td className="px-3 py-2.5">{t('common.total')}</td>
              <td className="tabular px-3 py-2.5 text-right">{num(sum('initial'))}</td>
              <td className="tabular px-3 py-2.5 text-right">{num(sum('transferred'))}</td>
              <td className="tabular px-3 py-2.5 text-right">{num(sum('sold'))}</td>
              <td className="tabular px-3 py-2.5 text-right">{num(sum('remaining'))}</td>
              {showSell && <td />}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </Drawer>
  )
}

function StockCountModal({ open, onClose, defaultBranch, lockBranch }: { open: boolean; onClose: () => void; defaultBranch: string; lockBranch: boolean }) {
  const { t } = useTranslation()
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const branches = useData((s) => s.branches)
  const categories = useData((s) => s.categories)
  const addCount = useData((s) => s.addCount)
  const [branchId, setBranchId] = useState(defaultBranch)
  const [cat, setCat] = useState(categories[0]?.id ?? '')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState(false)

  const list = products.filter((p) => p.categoryId === cat).map((p) => ({ p, system: stock.find((s) => s.productId === p.id && s.branchId === branchId)?.qty ?? 0 }))
  const changed = Object.entries(counts).filter(([id, v]) => v !== '' && Number(v) !== (stock.find((s) => s.productId === id && s.branchId === branchId)?.qty ?? 0))

  const reset = () => {
    setCounts({})
    onClose()
  }

  return (
    <>
      <Modal
        open={open}
        onClose={reset}
        size="lg"
        title={t('inventory.countTitle')}
        subtitle={t('inventory.countSub')}
        footer={
          <>
            <span className="mr-auto self-center text-[13px] text-slate-500">{t('inventory.varianceCount', { n: changed.length })}</span>
            <Button variant="secondary" onClick={reset}>
              {t('common.cancel')}
            </Button>
            <Button icon={ClipboardCheck} disabled={!Object.values(counts).some((v) => v !== '')} onClick={() => setConfirm(true)}>
              {t('inventory.saveCount')}
            </Button>
          </>
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <select
            className="input"
            value={branchId}
            disabled={lockBranch}
            onChange={(e) => {
              setBranchId(e.target.value)
              setCounts({})
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {loc(c.name)}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-slate-100/80 text-left text-[12px] font-semibold text-slate-700">
              <tr>
                <th className="w-12 py-2.5 pr-2 pl-4">{t('table.serial')}</th>
                <th className="px-4 py-2.5">{t('inventory.name')}</th>
                <th className="px-4 py-2.5 text-right">{t('inventory.systemQty')}</th>
                <th className="px-4 py-2.5 text-right">{t('inventory.countedQty')}</th>
                <th className="px-4 py-2.5 text-right">{t('inventory.variance')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map(({ p, system }, i) => {
                const v = counts[p.id]
                const diff = v === undefined || v === '' ? null : Number(v) - system
                return (
                  <tr key={p.id}>
                    <td className="tabular w-12 py-2.5 pr-2 pl-4 text-slate-500">{i + 1}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-800">{p.name}</p>
                    </td>
                    <td className="tabular px-4 py-2.5 text-right text-slate-600">{num(system)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="ml-auto w-24">
                        <AmountInput decimals value={v ?? ''} placeholder={String(system)} onValueChange={(x) => setCounts({ ...counts, [p.id]: x })} className="tabular h-8 text-right" />
                      </div>
                    </td>
                    <td className={cn('tabular px-4 py-2.5 text-right font-semibold', diff === null || diff === 0 ? 'text-slate-400' : diff > 0 ? 'text-emerald-600' : 'text-red-600')}>
                      {diff === null ? '—' : diff > 0 ? `+${diff}` : diff}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('inventory.saveCount')}
        message={t('inventory.countConfirm')}
        onConfirm={async () => {
          await addCount({
            branchId,
            lines: Object.entries(counts)
              .filter(([, v]) => v !== '')
              .map(([productId, v]) => ({ productId, counted: Math.max(0, Number(v)) })),
          })
          toast.success(t('inventory.countSaved'))
          reset()
        }}
      />
    </>
  )
}

/** General Manager / Accountant: buying price, default selling price and each branch's own selling price */
function PricesModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const { t } = useTranslation()
  const branches = useData((s) => s.branches)
  const setPrices = useData((s) => s.setPrices)
  const [buy, setBuy] = useState(String(product.buyPrice || ''))
  const [sell, setSell] = useState(String(product.sellPrice || ''))
  const [per, setPer] = useState<Record<string, string>>(() => Object.fromEntries(branches.map((b) => [b.id, String(product.branchPrices?.[b.id] || '')])))
  const [busy, setBusy] = useState(false)
  const L = useLookups()
  const [history, setHistory] = useState<PriceChange[] | null>(null)
  useEffect(() => {
    get<PriceChange[]>(`/products/${product.id}/price-history`)
      .then(setHistory)
      .catch(() => setHistory([]))
  }, [product.id])
  const save = async () => {
    setBusy(true)
    try {
      await setPrices(product.id, {
        buyPrice: Number(buy) || 0,
        sellPrice: Number(sell) || 0,
        branchPrices: branches.map((b) => ({ branchId: b.id, price: Number(per[b.id]) || 0 })),
      })
      toast.success(t('prices.saved', { name: product.name }))
      onClose()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('prices.title')}
      subtitle={product.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button icon={Tag} loading={busy} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('inventory.buyPrice')}>
          <AmountInput value={buy} onValueChange={setBuy} placeholder="0" suffix="TZS" className="tabular" />
        </Field>
        <Field label={t('prices.default')} hint={t('prices.defaultHint')}>
          <AmountInput value={sell} onValueChange={setSell} placeholder="0" suffix="TZS" className="tabular" />
        </Field>
      </div>
      <p className="mt-5 mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('prices.perBranch')}</p>
      <div className="divide-y divide-slate-100 rounded-xl border border-line">
        {branches.map((b) => (
          <div key={b.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 text-[13.5px] font-medium text-slate-800">{b.name}</span>
            <AmountInput className="tabular h-9 w-40 text-right" value={per[b.id] ?? ''} onValueChange={(v) => setPer((x) => ({ ...x, [b.id]: v }))} placeholder={num(Number(sell) || 0)} />
          </div>
        ))}
      </div>
      <p className="mt-2 text-[12px] text-slate-500">{t('prices.emptyUsesDefault')}</p>

      <p className="mt-6 mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('prices.history')}</p>
      {history === null ? (
        <p className="text-[13px] text-slate-500">{t('common.loading')}</p>
      ) : history.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-500">{t('prices.noHistory')}</p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-xl border border-line">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0">
              <tr className="bg-slate-50 text-left text-[12px] text-slate-700">
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">{t('common.date')}</th>
                <th className="px-3 py-2 font-semibold">{t('prices.which')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('prices.oldPrice')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('prices.newPrice')}</th>
                <th className="px-3 py-2 font-semibold">{t('prices.changedBy')}</th>
                <th className="px-3 py-2 font-semibold">{t('prices.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((h, i) => {
                // newest first: the first row for each price (buying, default, or a branch) is the one in use now
                const active = h.newPrice > 0 && history.findIndex((x) => x.kind === h.kind && x.branchId === h.branchId) === i
                return (
                  <tr key={h.id} className={active ? 'bg-emerald-50/60' : ''}>
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDateTime(h.at)}</td>
                    <td className="px-3 py-2">{h.kind === 'buy' ? t('inventory.buyPrice') : h.kind === 'sell' ? t('prices.default') : (L.branch(h.branchId ?? '')?.name ?? '')}</td>
                    <td className="tabular px-3 py-2 text-right text-slate-500">{h.oldPrice ? tzs(h.oldPrice) : '—'}</td>
                    <td className={cn('tabular px-3 py-2 text-right', active ? 'font-semibold text-slate-900' : 'text-slate-500 line-through')}>
                      {h.newPrice ? tzs(h.newPrice) : t('prices.removed')}
                    </td>
                    <td className="px-3 py-2">{L.user(h.by ?? '')?.name ?? '—'}</td>
                    <td className="px-3 py-2">
                      <Badge tone={active ? 'green' : 'neutral'}>{t(active ? 'prices.active' : 'prices.inactive')}</Badge>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
