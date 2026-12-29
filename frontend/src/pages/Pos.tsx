import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, FileText, Minus, Plus, Search, ShoppingCart, Trash2, UserPlus, Warehouse, X } from 'lucide-react'
import { toast } from '@/lib/alert'
import { groupDigits, Button, Field, Input, Select } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/overlays'
import { QtyInput } from '@/components/QtyInput'
import { NoBranchesYet, ProductThumb, payColor, payIcon, useLookups } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { toastError } from '@/lib/errors'
import { AttachmentLink, AttachmentPicker, type Attachment } from '@/components/AttachmentPicker'
import { loc } from '@/i18n'
import type { PaymentMethod, Sale } from '@/data/types'
import { cn, fmtDateTime, isoDay, num, priceAt, tzs } from '@/lib/utils'
import { SplitPayInput, blankSplit, splitOk, toSplits, type SplitRow } from '@/components/SplitPay'

const METHODS: PaymentMethod[] = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank', 'split']

export default function Pos() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const categories = useData((s) => s.categories)
  const allBranches = useData((s) => s.branches)
  const mainSells = useData((s) => s.settings.mainStoreSells)
  // when the main store does not sell, its goods must first be transferred to a branch
  const branches = mainSells ? allBranches : allBranches.filter((b) => b.type !== 'main')
  const customers = useData((s) => s.customers)
  const addSale = useData((s) => s.addSale)
  const addCustomer = useData((s) => s.addCustomer)

  const [branchId, setBranchId] = useState(scope ?? user.branchId ?? branches[0]?.id ?? '')
  const blocked = !mainSells && allBranches.find((b) => b.id === branchId)?.type === 'main'
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  // key: one line per product, except sold-by-measurement products, where each size is its own line
  const [cart, setCart] = useState<{ key: string; productId: string; qty: number; price: number; width?: string; length?: string; note?: string }[]>([])
  const [discount, setDiscount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [split, setSplit] = useState<SplitRow[]>(blankSplit)
  const [customerId, setCustomerId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [creditNote, setCreditNote] = useState('')
  const [newCust, setNewCust] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<Sale | null>(null)
  const [attach, setAttach] = useState<Attachment | null>(null)
  const [cartOpen, setCartOpen] = useState(false)

  const isService = (productId: string) => !!products.find((p) => p.id === productId)?.isService
  const qtyOf = (productId: string) => (isService(productId) ? Infinity : (stock.find((s) => s.productId === productId && s.branchId === branchId)?.qty ?? 0))

  // Only products that are actually in stock at this branch are offered for sale.
  const here = useMemo(() => {
    const ids = new Set(stock.filter((s) => s.branchId === branchId && s.qty > 0).map((s) => s.productId))
    return products.filter((p) => !p.isService && ids.has(p.id))
  }, [products, stock, branchId])
  const shownCats = useMemo(() => categories.filter((c) => here.some((p) => p.categoryId === c.id)), [categories, here])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    const c = shownCats.some((x) => x.id === cat) ? cat : 'all'
    return here.filter((p) => (c === 'all' || p.categoryId === c) && (!s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)))
  }, [here, shownCats, q, cat])

  const lines = cart.map((c) => ({ ...c, p: products.find((p) => p.id === c.productId)! }))
  const subtotal = lines.reduce((a, l) => a + l.qty * l.price, 0)
  const disc = Math.max(0, Number(discount) || 0)
  const discError = disc > subtotal && subtotal > 0
  const total = Math.max(0, subtotal - disc)

  const units = useData((s) => s.units)
  const byArea = (productId: string) => !!units.find((u) => u.id === products.find((p) => p.id === productId)?.unitId)?.byArea
  const area = (w?: string, l?: string) => Math.round((Number(w) || 0) * (Number(l) || 0) * 100) / 100
  const setSize = (key: string, patch: { width?: string; length?: string }) =>
    setCart((c) => c.map((x) => (x.key === key ? { ...x, ...patch, qty: area(patch.width ?? x.width, patch.length ?? x.length) } : x)))
  // sold by measurement: the m2 asked for, all sizes together, must be in stock
  const areaOver = (productId: string) => cart.filter((x) => x.productId === productId).reduce((a, x) => a + x.qty, 0) > qtyOf(productId) + 1e-9
  const sizeMissing = cart.some((x) => byArea(x.productId) && !(x.qty > 0))
  const sizeOver = cart.some((x) => byArea(x.productId) && areaOver(x.productId))

  const add = (productId: string) => {
    const avail = qtyOf(productId)
    if (isService(productId)) {
      // a new line for every job; the seller types the agreed price and what the job was
      setCart((c) => [...c, { key: `${productId}-${Date.now()}`, productId, qty: 1, price: 0, note: '' }])
      setCartOpen(true)
      return
    }
    if (byArea(productId)) {
      // a new line for every size; the seller types width and length
      const p = products.find((x) => x.id === productId)!
      setCart((c) => [...c, { key: `${productId}-${Date.now()}`, productId, qty: 0, price: priceAt(p, branchId), width: '', length: '' }])
      setCartOpen(true)
      return
    }
    setCart((c) => {
      const cur = c.find((x) => x.productId === productId)
      // one more, or what is left when less than one remains (half a bag, a part of a roll...)
      const step = Math.round(Math.min(1, avail - (cur?.qty ?? 0)) * 100) / 100
      if (step <= 0) {
        toast.warning(t('sales.stockLimit', { n: avail }))
        return c
      }
      const price = priceAt(
        products.find((p) => p.id === productId)!,
        branchId,
      )
      return cur ? c.map((x) => (x.productId === productId ? { ...x, qty: Math.round((x.qty + step) * 100) / 100 } : x)) : [...c, { key: productId, productId, qty: step, price }]
    })
  }
  const setQty = (productId: string, qty: number) => {
    const avail = qtyOf(productId)
    if (qty > avail) toast.warning(t('sales.stockLimit', { n: avail }))
    const next = Math.round(Math.min(avail, qty) * 100) / 100
    if (next > 0) setCart((c) => c.map((x) => (x.productId === productId ? { ...x, qty: next } : x)))
  }
  const remove = (key: string) => setCart((c) => c.filter((x) => x.key !== key))
  const setNote = (key: string, note: string) => setCart((c) => c.map((x) => (x.key === key ? { ...x, note } : x)))
  const setPrice = (key: string, price: number) => setCart((c) => c.map((x) => (x.key === key ? { ...x, price } : x)))

  const reset = () => {
    setCart([])
    setDiscount('')
    setMethod('cash')
    setReference('')
    setSplit(blankSplit())
    setCustomerId('')
    setDueDate('')
    setCreditNote('')
    setAttach(null)
  }

  /** Errors propagate so the confirm dialog (completing) or the caller (draft) can show them */
  const record = async (status: 'completed' | 'draft') => {
    const sale = await addSale({
      customerId: customerId || null,
      branchId,
      items: lines.map((l) =>
        isService(l.productId)
          ? { productId: l.productId, qty: 1, price: l.price, note: (l.note ?? '').trim() }
          : byArea(l.productId)
            ? { productId: l.productId, qty: l.qty, price: l.price, width: Number(l.width), length: Number(l.length) }
            : { productId: l.productId, qty: l.qty, price: l.price },
      ),
      discount: disc,
      paymentMethod: method,
      reference: method === 'cash' || method === 'credit' || method === 'split' ? '' : reference,
      ...(method === 'split' ? { splits: toSplits(split) } : {}),
      status,
      ...(method === 'credit' ? { dueDate, creditNote: creditNote.trim() } : {}),
      attachmentFile: attach?.url ?? null,
    })
    setCartOpen(false)
    if (status === 'draft') {
      toast.success(t('sales.drafted', { receipt: sale.receiptNo }))
      reset()
    } else if (sale.status === 'credit_acc') {
      toast.success(t('debts.sentForApproval', { receipt: sale.receiptNo }))
      reset()
    } else {
      toast.success(t('sales.completed', { receipt: sale.receiptNo }))
      setDone(sale)
    }
  }

  const saveDraft = async () => {
    setSaving(true)
    try {
      await record('draft')
    } catch (e) {
      toastError(e)
    } finally {
      setSaving(false)
    }
  }

  if (!branches.length) return <NoBranchesYet />

  if (blocked && (scope || !companyWide(user.role)))
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
        <Warehouse className="mx-auto size-10 text-amber-600" />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">{t('sales.mainNoSellTitle')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('sales.mainNoSellText')}</p>
      </div>
    )

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 md:text-2xl">{t('sales.posTitle')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('sales.posSub')}</p>
        </div>
        {companyWide(user.role) && !scope && (
          <div className="w-full md:w-64">
            <Select
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value)
                setCart([])
              }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <div>
        {/* Products; the search and the cart button stay at the top while scrolling */}
        <div className="min-w-0">
          <div className="sticky top-16 z-10 -mx-1 flex gap-2 bg-canvas/95 px-1 py-2 backdrop-blur">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('sales.searchProducts')}
                className="input h-11 rounded-xl pl-11 text-[15px] shadow-[var(--shadow-card)]"
              />
            </div>
            <button
              onClick={() => setCartOpen(true)}
              disabled={!lines.length}
              className={cn(
                'flex h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-4 text-sm font-semibold shadow-[var(--shadow-card)] transition disabled:cursor-not-allowed',
                lines.length ? 'bg-navy-900 text-white hover:bg-navy-800' : 'border border-line bg-white text-slate-400',
              )}
            >
              <span className="relative">
                <ShoppingCart className="size-5" />
                {lines.length > 0 && (
                  <span className="absolute -top-2 -right-2.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-amber-400 px-1 text-[10.5px] font-bold text-navy-950">{lines.length}</span>
                )}
              </span>
              <span className="hidden sm:inline">{t('sales.cart')}</span>
              {lines.length > 0 && <span className="tabular border-l border-white/25 pl-2.5">{tzs(total)}</span>}
            </button>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {[{ id: 'all', name: { sw: t('sales.allCategories'), en: t('sales.allCategories') } }, ...shownCats].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                className={cn(
                  'shrink-0 cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition',
                  cat === c.id || (c.id === 'all' && !shownCats.some((x) => x.id === cat)) ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-white text-slate-600 hover:border-slate-300',
                )}
              >
                {loc(c.name)}
              </button>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {list.map((p) => {
              const avail = qtyOf(p.id)
              const inCart = cart.find((c) => c.productId === p.id)?.qty ?? 0
              const low = !p.isService && avail <= branchMin(p, branchId)
              return (
                <button
                  key={p.id}
                  onClick={() => add(p.id)}
                  className={cn(
                    'card relative flex cursor-pointer flex-col p-3.5 text-left transition hover:-translate-y-0.5 hover:border-navy-300 hover:shadow-md',
                    inCart > 0 && 'border-navy-600 ring-2 ring-navy-100',
                  )}
                >
                  {inCart > 0 && <span className="absolute top-2.5 right-2.5 grid h-5 min-w-5 place-items-center rounded-full bg-navy-900 px-1.5 text-[11px] font-bold text-white">{inCart}</span>}
                  <ProductThumb product={p} />
                  <p className="mt-2.5 line-clamp-2 min-h-[2.5rem] text-[13px] leading-snug font-medium text-slate-800">{p.name}</p>
                  <div className="mt-2 flex items-end justify-between gap-1">
                    <p className="text-[14px] font-semibold text-navy-900">{p.isService ? t('sales.priceByJob') : tzs(priceAt(p, branchId))}</p>
                  </div>
                  <p className={cn('mt-1 text-[11.5px] font-medium', low ? 'text-amber-700' : 'text-emerald-700')}>
                    {p.isService ? t('sales.serviceTag') : `${t('sales.available', { n: num(avail) })} · ${loc(L.unit(p.unitId)?.name).toLowerCase()}`}
                  </p>
                </button>
              )
            })}
          </div>
          {list.length === 0 && <p className="py-16 text-center text-sm text-slate-500">{here.length === 0 ? t('sales.noStockHere') : t('common.noResults')}</p>}
        </div>
      </div>

      {/* Cart and checkout: a popup in the middle of the screen */}
      <Modal
        open={cartOpen && lines.length > 0}
        onClose={() => setCartOpen(false)}
        centered
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-5 text-navy-800" />
            {t('sales.cart')}
            <span className="rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-800">{t('sales.itemsInCart', { n: lines.length })}</span>
          </span>
        }
        subtitle={
          <button
            onClick={() => {
              setCart([])
              setCartOpen(false)
            }}
            className="cursor-pointer text-xs font-medium text-red-600 underline-offset-2 hover:underline"
          >
            {t('sales.clearCart')}
          </button>
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCartOpen(false)}>
              {t('sales.addMore')}
            </Button>
            <Button variant="secondary" icon={FileText} disabled={!lines.length || sizeMissing || sizeOver || saving} loading={saving} onClick={saveDraft}>
              {t('sales.saveDraft')}
            </Button>
            <Button
              variant="success"
              size="lg"
              icon={CheckCircle2}
              disabled={
                !lines.length ||
                sizeMissing ||
                sizeOver ||
                discError ||
                lines.some((l) => !l.price) ||
                (method === 'credit' && (!customerId || !dueDate)) ||
                (method === 'split' && !splitOk(split, total))
              }
              onClick={() => setConfirm(true)}
            >
              {t('sales.complete')} · {tzs(total)}
            </Button>
          </>
        }
      >
        <div className="-mx-6 -my-5 grid md:grid-cols-[1fr_300px]">
          <div className="min-w-0 border-line md:border-r">
            {/* Customer */}
            <div className="border-b border-line px-5 py-3.5">
              <label className="label">{t('sales.customer')}</label>
              <div className="flex gap-2">
                <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="h-9">
                  <option value="">{t('sales.walkIn')}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </Select>
                <Button variant="secondary" size="icon" onClick={() => setNewCust(true)} title={t('sales.newCustomer')}>
                  <UserPlus className="size-4" />
                </Button>
              </div>
            </div>

            <div className="min-h-[120px] flex-1 overflow-y-auto">
              {lines.length === 0 ? (
                <div className="flex flex-col items-center px-6 py-10 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-slate-100 text-slate-400">
                    <ShoppingCart className="size-5" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-slate-700">{t('sales.cartEmpty')}</p>
                  <p className="mt-1 text-xs text-slate-500">{t('sales.cartEmptyText')}</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {lines.map((l) => (
                    <li key={l.key} className="flex gap-3 px-5 py-3">
                      <ProductThumb product={l.p} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[13px] leading-snug font-medium text-slate-800">{l.p.name}</p>
                          <button onClick={() => remove(l.key)} className="cursor-pointer text-slate-300 hover:text-red-600" aria-label={t('common.delete')}>
                            <X className="size-4" />
                          </button>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span>TZS</span>
                          <input
                            value={l.price ? l.price.toLocaleString('en-US') : ''}
                            onChange={(e) => setPrice(l.key, Number(e.target.value.replace(/\D/g, '')) || 0)}
                            title={t('sales.editPrice')}
                            className={cn(
                              'tabular h-6 w-24 rounded-md border border-transparent bg-slate-50 px-1.5 text-xs font-medium text-slate-700 outline-none hover:border-slate-200 focus:border-navy-400 focus:bg-white',
                              !l.p.isService && l.price !== priceAt(l.p, branchId) && 'border-amber-300 bg-amber-50 text-amber-800',
                            )}
                          />
                          <span>/ {loc(L.unit(l.p.unitId)?.name).toLowerCase()}</span>
                        </div>
                        {l.p.isService ? (
                          <div className="mt-2 flex items-center justify-between gap-3">
                            <input
                              value={l.note ?? ''}
                              onChange={(e) => setNote(l.key, e.target.value)}
                              maxLength={200}
                              placeholder={t('sales.jobNotePh')}
                              className="input h-8 min-w-0 flex-1 text-xs"
                            />
                            <span className="tabular text-[13.5px] font-semibold text-slate-900">{tzs(l.price)}</span>
                          </div>
                        ) : byArea(l.productId) ? (
                          <div className="mt-2">
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              <SizeInput label={t('sales.width')} value={l.width ?? ''} onChange={(v) => setSize(l.key, { width: v })} />
                              <span>×</span>
                              <SizeInput label={t('sales.length')} value={l.length ?? ''} onChange={(v) => setSize(l.key, { length: v })} />
                              <span>m</span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between">
                              <span className={cn('text-xs', areaOver(l.productId) ? 'font-semibold text-red-600' : 'text-slate-500')}>
                                = {num(l.qty)} m²{areaOver(l.productId) && ` · ${t('sales.stockLimit', { n: qtyOf(l.productId) })}`}
                              </span>
                              <span className="tabular text-[13.5px] font-semibold text-slate-900">{tzs(Math.round(l.qty * l.price))}</span>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2 flex items-center justify-between">
                            <div className="flex items-center rounded-lg border border-slate-200">
                              <button
                                onClick={() => (l.qty <= 1 ? remove(l.productId) : setQty(l.productId, l.qty - 1))}
                                className="grid size-7 cursor-pointer place-items-center text-slate-500 hover:text-slate-900"
                              >
                                {l.qty <= 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}
                              </button>
                              <QtyInput value={l.qty} max={qtyOf(l.productId)} onCommit={(n) => setQty(l.productId, n)} />
                              <button onClick={() => setQty(l.productId, l.qty + 1)} className="grid size-7 cursor-pointer place-items-center text-slate-500 hover:text-slate-900">
                                <Plus className="size-3.5" />
                              </button>
                            </div>
                            <span className="tabular text-[13.5px] font-semibold text-slate-900">{tzs(l.qty * l.price)}</span>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="space-y-3.5 border-t border-line bg-slate-50/50 px-5 py-4 md:border-t-0">
            <div className="space-y-2 text-[13px]">
              <div className="flex justify-between text-slate-600">
                <span>{t('sales.subtotal')}</span>
                <span className="tabular font-medium text-slate-900">{tzs(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-slate-600">
                <span>{t('sales.discount')}</span>
                <input
                  value={groupDigits(discount)}
                  onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder="0"
                  className={cn('input tabular h-8 w-32 text-right', discError && 'border-red-400')}
                />
              </div>
              {discError && <p className="text-right text-xs text-red-600">{t('sales.exceedsDiscount')}</p>}
              <div className="flex items-baseline justify-between border-t border-dashed border-slate-200 pt-2.5">
                <span className="text-sm font-semibold text-slate-900">{t('sales.totalDue')}</span>
                <span className="tabular text-xl font-bold text-navy-900">{tzs(total)}</span>
              </div>
            </div>

            <div>
              <p className="label">{t('sales.paymentMethod')}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {METHODS.map((m) => {
                  const Icon = payIcon[m]
                  return (
                    <button
                      key={m}
                      onClick={() => setMethod(m)}
                      className={cn(
                        'flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[11.5px] font-medium transition',
                        method === m ? 'border-navy-700 bg-navy-50 text-navy-900 ring-1 ring-navy-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                      )}
                    >
                      <Icon className={cn('size-4', payColor[m])} />
                      {t(`payment.${m}`)}
                    </button>
                  )
                })}
              </div>
              {method === 'credit' && (
                <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
                  <p className="text-[12px] text-amber-900">{t('debts.posHelp')}</p>
                  {!customerId && <p className="text-[12px] font-semibold text-red-600">{t('debts.needCustomer')}</p>}
                  <label className="block text-[12px] font-medium text-slate-700">
                    {t('debts.dueDate')} <span className="text-red-500">*</span>
                    <Input type="date" className="mt-1 h-9" value={dueDate} min={isoDay(new Date())} onChange={(e) => setDueDate(e.target.value)} />
                  </label>
                  <Input className="h-9" value={creditNote} maxLength={200} onChange={(e) => setCreditNote(e.target.value)} placeholder={t('debts.notePh')} />
                </div>
              )}
              {method === 'split' && <SplitPayInput rows={split} onChange={setSplit} total={total} />}
              {method !== 'cash' && method !== 'credit' && method !== 'split' && (
                <Input className="mt-2 h-9" value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={`${t('sales.reference')} · ${t('sales.referencePh')}`} />
              )}
            </div>

            <div>
              <p className="label">
                {t('sales.attachment')} <span className="font-normal text-slate-400">· {t('common.optional')}</span>
              </p>
              <AttachmentPicker value={attach} onChange={setAttach} />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => record('completed')}
        tone="success"
        title={t('sales.completeTitle')}
        message={
          method === 'credit'
            ? t('debts.confirmText', { total: tzs(total), customer: L.customer(customerId)?.name ?? '', due: dueDate })
            : t('sales.completeText', {
                total: tzs(total),
                method:
                  method === 'split'
                    ? toSplits(split)
                        .map((p) => `${t(`payment.${p.method}`)} ${num(p.amount)}`)
                        .join(' + ')
                    : t(`payment.${method}`),
              })
        }
        confirmLabel={t('sales.complete')}
      />

      <NewCustomerModal
        open={newCust}
        onClose={() => setNewCust(false)}
        onSave={async (name, phone) => {
          const c = await addCustomer({ name, phone, email: '', address: '', branchId })
          setCustomerId(c.id)
          toast.success(t('customers.saved', { name }))
          setNewCust(false)
        }}
      />

      {done && (
        <Modal
          open
          onClose={() => {
            setDone(null)
            reset()
          }}
          size="sm"
          title={t('sales.saleDetails')}
          footer={
            <>
              <Button variant="secondary" onClick={() => navigate('/sales')}>
                {t('nav.sales')}
              </Button>
              <Button
                icon={Plus}
                onClick={() => {
                  setDone(null)
                  reset()
                }}
              >
                {t('dashboard.newSale')}
              </Button>
            </>
          }
        >
          <ReceiptView sale={done} />
        </Modal>
      )}
    </div>
  )
}

export function ReceiptView({ sale }: { sale: Sale }) {
  const { t } = useTranslation()
  const L = useLookups()
  const settings = useData((s) => s.settings)
  const subtotal = sale.items.reduce((a, i) => a + i.qty * i.price, 0)
  return (
    <div>
      {sale.status === 'completed' && (
        <div className="mb-5 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="size-6" />
          </span>
          <p className="mt-2 text-2xl font-bold text-slate-900">{tzs(sale.total)}</p>
          <p className="text-[13px] text-slate-500">
            {sale.receiptNo} · {fmtDateTime(sale.date)}
          </p>
        </div>
      )}
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-[13px]">
        <p className="text-center text-xs font-bold tracking-wider text-slate-800">{settings.name}</p>
        <p className="text-center text-[11px] text-slate-500">
          {L.branch(sale.branchId)?.name} · TIN {settings.tin}
        </p>
        <div className="my-3 border-t border-dashed border-slate-300" />
        <ul className="space-y-2">
          {sale.items.map((i) => (
            <li key={`${i.productId}-${i.width}-${i.length}-${i.note}`} className="flex justify-between gap-3">
              <span className="text-slate-700">
                {L.product(i.productId)?.name}
                <span className="block text-[11.5px] text-slate-400">
                  {i.note ? i.note : i.width ? `${num(i.width)} × ${num(i.length ?? 0)} m = ${num(i.qty)} m²` : num(i.qty)} × {tzs(i.price)}
                </span>
              </span>
              <span className="tabular font-medium text-slate-900">{tzs(i.qty * i.price)}</span>
            </li>
          ))}
        </ul>
        <div className="my-3 border-t border-dashed border-slate-300" />
        <dl className="space-y-1">
          <div className="flex justify-between text-slate-600">
            <dt>{t('sales.subtotal')}</dt>
            <dd className="tabular">{tzs(subtotal)}</dd>
          </div>
          {sale.discount > 0 && (
            <div className="flex justify-between text-slate-600">
              <dt>{t('sales.discount')}</dt>
              <dd className="tabular">−{tzs(sale.discount)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold text-slate-900">
            <dt>{t('common.total')}</dt>
            <dd className="tabular">{tzs(sale.total)}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>{t('sales.paymentMethod')}</dt>
            <dd>
              {sale.paymentMethod === 'split' && sale.splits?.length ? sale.splits.map((p) => `${t(`payment.${p.method}`)} ${num(p.amount)}`).join(' + ') : t(`payment.${sale.paymentMethod}`)}
              {sale.reference && ` · ${sale.reference}`}
            </dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>{t('sales.customer')}</dt>
            <dd>{L.customer(sale.customerId)?.name ?? t('sales.walkIn')}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>{t('sales.seller')}</dt>
            <dd>{L.user(sale.sellerId)?.name}</dd>
          </div>
        </dl>
        <p className="mt-3 text-center text-[11px] text-slate-400">{settings.receiptFooter}</p>
      </div>
      {sale.attachmentUrl && (
        <div className="mt-4">
          <p className="label">{t('sales.attachment')}</p>
          <AttachmentLink url={sale.attachmentUrl} label={t('sales.viewAttachment')} />
        </div>
      )}
    </div>
  )
}

function NewCustomerModal({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (name: string, phone: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [err, setErr] = useState<{ name?: string; phone?: string }>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const e: typeof err = {}
    if (!name.trim()) e.name = t('validation.required')
    if (!/^\+?[\d\s]{9,15}$/.test(phone.trim())) e.phone = t('validation.invalidPhone')
    setErr(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await onSave(name.trim(), phone.trim())
      setName('')
      setPhone('')
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={t('sales.newCustomer')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('sales.customerName')} required error={err.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('customers.namePh')} invalid={!!err.name} autoFocus />
        </Field>
        <Field label={t('common.phone')} required error={err.phone}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+255 7XX XXX XXX" invalid={!!err.phone} />
        </Field>
      </div>
    </Modal>
  )
}

/**
 * Quantity box the seller can type into freely (e.g. clear it and type 25, or 2.5 for kilo/metre).
 * The cart updates while typing when the number is valid; leaving the box empty or 0 puts the old value back.
 */

/** Width or length in metres for products sold by measurement */
function SizeInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <input
      inputMode="decimal"
      value={value}
      placeholder={label}
      aria-label={label}
      onChange={(e) =>
        onChange(
          e.target.value
            .replace(',', '.')
            .replace(/[^\d.]/g, '')
            .replace(/(\..*)\./g, '$1')
            .replace(/^(\d*\.\d{0,2}).*$/, '$1'),
        )
      }
      className={cn(
        'tabular h-8 w-20 rounded-md border px-2 text-center text-[13px] font-semibold text-slate-800 outline-none focus:border-navy-400',
        value ? 'border-slate-200' : 'border-amber-300 bg-amber-50',
      )}
    />
  )
}
