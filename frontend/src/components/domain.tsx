import {
  FileClock,
  Banknote,
  Building2,
  Cable,
  Cylinder,
  DoorClosed,
  Flame,
  Hammer,
  House,
  Layers,
  Package,
  Ruler,
  Smartphone,
  Wrench,
  Columns3,
  Plus,
  Store,
  Vault,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Badge, Button, EmptyState, type Tone } from './ui/primitives'
import { useCurrentUser } from '@/store/session'
import { useData } from '@/store/data'
import type { Expense, PaymentMethod, Product, Role, Sale, SplitPart, TransferStatus } from '@/data/types'
import { cn, num } from '@/lib/utils'

const categoryIcons: Record<string, LucideIcon> = {
  hammer: Hammer,
  roof: House,
  pipe: Cylinder,
  rebar: Columns3,
  ruler: Ruler,
  layers: Layers,
  flame: Flame,
  wrench: Wrench,
  cable: Cable,
  door: DoorClosed,
}
const categoryTints = [
  'bg-navy-50 text-navy-700',
  'bg-sky-50 text-sky-700',
  'bg-slate-100 text-slate-700',
  'bg-amber-50 text-amber-700',
  'bg-emerald-50 text-emerald-700',
  'bg-violet-50 text-violet-700',
]

export function ProductThumb({ product, size = 'md' }: { product: Product; size?: 'sm' | 'md' | 'lg' }) {
  const category = useData((s) => s.categories.find((c) => c.id === product.categoryId))
  const Icon = categoryIcons[category?.icon ?? ''] ?? Package
  const idx = Number(product.categoryId.replace(/\D/g, '')) || 0
  const dim = size === 'sm' ? 'size-8 rounded-lg' : size === 'lg' ? 'size-16 rounded-xl' : 'size-10 rounded-lg'
  if (product.image) return <img src={product.image} alt="" className={cn(dim, 'shrink-0 object-cover ring-1 ring-line')} />
  return (
    <span className={cn(dim, 'grid shrink-0 place-items-center', categoryTints[idx % categoryTints.length])}>
      <Icon className={size === 'lg' ? 'size-7' : size === 'sm' ? 'size-4' : 'size-5'} strokeWidth={1.75} />
    </span>
  )
}

export function CategoryIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = categoryIcons[icon] ?? Package
  return <Icon className={className} />
}
export const categoryIconKeys = Object.keys(categoryIcons)

export type StockState = 'in' | 'low' | 'out'
export function stockState(qty: number, min: number): StockState {
  if (qty <= 0) return 'out'
  if (qty <= min) return 'low'
  return 'in'
}

export function StockBadge({ state }: { state: StockState }) {
  const { t } = useTranslation()
  const tone: Tone = state === 'out' ? 'red' : state === 'low' ? 'orange' : 'green'
  return <Badge tone={tone}>{t(`stock.${state}`)}</Badge>
}

export function SaleStatusBadge({ status }: { status: Sale['status'] }) {
  const { t } = useTranslation()
  const tone: Tone = status === 'completed' ? 'green' : status === 'draft' ? 'neutral' : status === 'credit_acc' || status === 'credit_gm' ? 'blue' : 'red'
  return <Badge tone={tone}>{t(`saleStatus.${status}`)}</Badge>
}

export const transferTone: Record<TransferStatus, Tone> = { pending: 'orange', approved: 'blue', shipped: 'violet', received: 'green', rejected: 'red' }
export function TransferBadge({ status, className }: { status: TransferStatus; className?: string }) {
  const { t } = useTranslation()
  return (
    <Badge tone={transferTone[status]} className={className}>
      {t(`transferStatus.${status}`)}
    </Badge>
  )
}

/** An expense's purpose; older records fall back to their fixed type */
export function expensePurpose(e: Pick<Expense, 'purpose' | 'category'>, t: (k: string) => string) {
  return e.purpose || t(`expenseCat.${e.category ?? 'other'}`)
}

/** Totals per purpose; purposes typed the same way (ignoring case and spaces) are added together */
export function byPurpose(list: Expense[], t: (k: string) => string) {
  const m = new Map<string, { key: string; label: string; n: number; total: number }>()
  for (const e of list) {
    const label = expensePurpose(e, t)
    const key = label.toLowerCase().replace(/\s+/g, ' ').trim()
    const cur = m.get(key) ?? { key, label, n: 0, total: 0 }
    cur.n++
    cur.total += e.amount
    m.set(key, cur)
  }
  return [...m.values()].sort((a, b) => b.total - a.total)
}

export function ExpenseStatusBadge({ status }: { status: Expense['status'] }) {
  const { t } = useTranslation()
  const tone: Tone = status === 'approved' ? 'green' : status === 'pending' ? 'orange' : 'red'
  return <Badge tone={tone}>{t(`expenseStatus.${status}`)}</Badge>
}

/** Where an expense's money came from: the day's cash, or the safe */
export function PaidFromPill({ from }: { from: Expense['paidFrom'] }) {
  const { t } = useTranslation()
  const safe = from === 'safe'
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap', safe ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}
    >
      {safe ? <Vault className="size-3" /> : <Banknote className="size-3" />}
      {t(safe ? 'expenses.fromSafe' : 'expenses.fromCash')}
    </span>
  )
}

const payIcon: Record<PaymentMethod, LucideIcon> = { cash: Banknote, mpesa: Smartphone, tigopesa: Smartphone, airtel: Smartphone, bank: Building2, credit: FileClock, split: Layers }
const payColor: Record<PaymentMethod, string> = {
  cash: 'text-emerald-600',
  mpesa: 'text-red-600',
  tigopesa: 'text-sky-600',
  airtel: 'text-rose-600',
  bank: 'text-navy-700',
  credit: 'text-amber-600',
  split: 'text-violet-600',
}
export function PaymentLabel({ method, splits }: { method: PaymentMethod; splits?: SplitPart[] }) {
  const { t } = useTranslation()
  const Icon = payIcon[method]
  if (method === 'split' && splits?.length)
    return (
      <span className="inline-flex flex-col gap-0.5 text-slate-700">
        <span className="inline-flex items-center gap-1.5">
          <Icon className={cn('size-4', payColor.split)} />
          {t('payment.split')}
        </span>
        <span className="text-[11.5px] whitespace-nowrap text-slate-500">{splits.map((p) => `${t(`payment.${p.method}`)} ${num(p.amount)}`).join(' + ')}</span>
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-700">
      <Icon className={cn('size-4', payColor[method])} />
      {t(`payment.${method}`)}
    </span>
  )
}
export { payIcon, payColor }

export function RoleBadge({ role }: { role: Role }) {
  const { t } = useTranslation()
  const tone: Tone = ({ admin: 'navy', accountant: 'green', auditor: 'neutral', branch_manager: 'violet', sales: 'blue', storekeeper: 'orange' } as const)[role]
  return (
    <Badge tone={tone} dot={false}>
      {t(`roles.${role}`)}
    </Badge>
  )
}

/** Lookup helpers */
export function useLookups() {
  const branches = useData((s) => s.branches)
  const users = useData((s) => s.users)
  const products = useData((s) => s.products)
  const customers = useData((s) => s.customers)
  const units = useData((s) => s.units)
  const categories = useData((s) => s.categories)
  const suppliers = useData((s) => s.suppliers)
  return {
    branch: (id: string | null) => branches.find((b) => b.id === id),
    user: (id: string | null) => users.find((u) => u.id === id),
    product: (id: string) => products.find((p) => p.id === id),
    customer: (id: string | null) => customers.find((c) => c.id === id),
    unit: (id: string) => units.find((u) => u.id === id),
    category: (id: string) => categories.find((c) => c.id === id),
    supplier: (id: string | null) => suppliers.find((s) => s.id === id),
  }
}

/** Shown by pages that need at least one branch, before the General Manager has created any. */
export function NoBranchesYet({ title, text }: { title?: string; text?: string } = {}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()
  return (
    <div className="card">
      <EmptyState
        icon={Store}
        title={title ?? t('empty.noBranchesTitle')}
        text={text ?? (user?.role === 'admin' ? t('empty.noBranchesAdmin') : t('empty.noBranchesStaff'))}
        action={
          user?.role === 'admin' ? (
            <Button icon={Plus} onClick={() => navigate('/branches')}>
              {t('branches.new')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

/** Clear "Main Store" / "Branch" tag shown next to a store's name. */
export function StoreTypeTag({ type, size = 'md' }: { type: 'main' | 'branch'; size?: 'sm' | 'md' }) {
  const { t } = useTranslation()
  const main = type === 'main'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-lg font-semibold whitespace-nowrap',
        size === 'md' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-[11.5px]',
        main ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 ring-inset',
      )}
    >
      {main ? <Warehouse className={size === 'md' ? 'size-4' : 'size-3.5'} /> : <Store className={size === 'md' ? 'size-4' : 'size-3.5'} />}
      {main ? t('branches.mainStore') : t('dashboard.branchStore')}
    </span>
  )
}
