import { QtyInput } from '@/components/QtyInput'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, CalendarClock, Check, ChevronLeft, ChevronRight, Minus, Package, Plus, Search, Trash2, UserPlus } from 'lucide-react'
import { AmountInput, Button, Field, Input } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { useCurrentUser } from '@/store/session'
import { confirmAlert, toast } from '@/lib/alert'
import { errorMessage } from '@/lib/errors'
import { cn, fmtDate, isoDay, num, priceAt, tzs, qtyText } from '@/lib/utils'

interface Line {
  productId: string
  qty: number
  price: number
  width?: number
  length?: number
}

const STEPS = ['products', 'customer', 'deadline'] as const

/**
 * New customer / company tender debt, step by step:
 * 1. the products taken, 2. the customer or company, 3. the deadline and tender details, then it goes for approval.
 */
export function NewDebtWizard({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const customers = useData((s) => s.customers)
  const addSale = useData((s) => s.addSale)
  const addCustomer = useData((s) => s.addCustomer)
  const branchId = user.branchId ?? ''
  const [step, setStep] = useState(0)
  const [lines, setLines] = useState<Line[]>([])
  const [q, setQ] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [cq, setCq] = useState('')
  const [newCust, setNewCust] = useState<{ name: string; phone: string; address: string } | null>(null)
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [discount, setDiscount] = useState('')
  const [error, setError] = useState('')

  const qtyOf = (id: string) => stock.find((s) => s.productId === id && s.branchId === branchId)?.qty ?? 0
  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return [] // the user searches; nothing is listed until they type
    return products
      .filter((p) => qtyOf(p.id) > 0 && p.name.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 30)
  }, [products, stock, q, branchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const custFound = useMemo(() => {
    const s = cq.trim().toLowerCase()
    return customers.filter((c) => !s || c.name.toLowerCase().includes(s) || c.phone.includes(s)).slice(0, 20)
  }, [customers, cq])

  const subtotal = lines.reduce((a, l) => a + Math.round(l.qty * l.price), 0)
  const disc = Number(discount) || 0
  const total = subtotal - disc

  const add = (id: string) => {
    const p = products.find((x) => x.id === id)!
    setLines((ls) =>
      ls.some((l) => l.productId === id)
        ? byArea(id)
          ? ls
          : ls.map((l) => (l.productId === id ? { ...l, qty: Math.min(qtyOf(id), l.qty + 1) } : l))
        : [...ls, byArea(id) ? { productId: id, qty: 0, price: priceAt(p, branchId), width: 0, length: 0 } : { productId: id, qty: 1, price: priceAt(p, branchId) }],
    )
    setError('')
  }
  const units = useData((s) => s.units)
  const byArea = (id: string) => !!units.find((u) => u.id === products.find((p) => p.id === id)?.unitId)?.byArea
  // sold by measurement: the quantity is width x length (m2)
  const setLine = (id: string, patch: Partial<Line>) =>
    setLines((ls) =>
      ls.map((l) => {
        if (l.productId !== id) return l
        const n = { ...l, ...patch }
        return byArea(id) ? { ...n, qty: Math.round((n.width ?? 0) * (n.length ?? 0) * 100) / 100 } : n
      }),
    )

  const next = async () => {
    setError('')
    if (step === 0) {
      if (!lines.length) return setError(t('debts.w.needProducts'))
      const over = lines.find((l) => l.qty > qtyOf(l.productId) || !(l.qty > 0) || !(l.price > 0))
      if (over) return setError(t('debts.w.badLine', { product: L.product(over.productId)?.name, n: num(qtyOf(over.productId)) }))
      if (disc > subtotal) return setError(t('debts.w.badDiscount'))
    }
    if (step === 1) {
      if (newCust) {
        if (newCust.name.trim().length < 2) return setError(t('debts.w.needName'))
        try {
          const c = await addCustomer({ name: newCust.name.trim(), phone: newCust.phone.trim(), email: '', address: newCust.address.trim(), branchId })
          setCustomerId(c.id)
          setNewCust(null)
          toast.success(t('customers.saved', { name: c.name }))
        } catch (e) {
          return setError(errorMessage(e))
        }
      } else if (!customerId) return setError(t('debts.w.needCustomer'))
    }
    if (step < 2) return setStep(step + 1)
    if (!dueDate) return setError(t('debts.w.needDue'))
    const ok = await confirmAlert({
      title: t('debts.w.confirmTitle'),
      text: t('debts.w.confirmText'),
      rows: [
        [t('debts.customer'), L.customer(customerId)?.name ?? ''],
        [t('debts.w.items'), lines.map((l) => `${L.product(l.productId)?.name} × ${qtyText(l)}`).join(', ')],
        [t('debts.total'), tzs(total)],
        [t('debts.dueDate'), fmtDate(`${dueDate}T12:00:00`)],
        ...(note.trim() ? ([[t('debts.note'), note.trim()]] as [string, string][]) : []),
      ],
      confirmLabel: t('debts.w.send'),
      action: () =>
        addSale({
          branchId,
          customerId,
          items: lines,
          discount: disc,
          paymentMethod: 'credit',
          reference: '',
          status: 'completed',
          dueDate,
          creditNote: note.trim(),
        }),
      describeError: errorMessage,
    })
    if (!ok) return
    toast.success(t('debts.w.sent'))
    onClose()
  }

  const stepIcon = [Package, Building2, CalendarClock]
  return (
    <Modal
      open
      centered
      size="lg"
      onClose={onClose}
      title={t('debts.w.title')}
      subtitle={t('debts.w.subtitle')}
      footer={
        <>
          {step > 0 ? (
            <Button variant="secondary" icon={ChevronLeft} onClick={() => setStep(step - 1)}>
              {t('debts.w.back')}
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          )}
          <Button icon={step === 2 ? Check : ChevronRight} onClick={next}>
            {step === 2 ? t('debts.w.send') : newCust && step === 1 ? t('debts.w.saveCustomer') : t('debts.w.next')}
          </Button>
        </>
      }
    >
      {/* steps */}
      <ol className="mb-5 grid grid-cols-3 gap-2">
        {STEPS.map((s, i) => {
          const Icon = stepIcon[i]
          return (
            <li
              key={s}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium',
                i === step ? 'border-navy-700 bg-navy-50 text-navy-900' : i < step ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-400',
              )}
            >
              <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-[11px] text-white', i === step ? 'bg-navy-700' : i < step ? 'bg-emerald-600' : 'bg-slate-300')}>
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              <Icon className="hidden size-4 sm:block" />
              <span className="leading-tight">{t(`debts.w.step.${s}`)}</span>
            </li>
          )
        })}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('debts.w.searchProduct')} className="pl-9" />
          </div>
          <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {found.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => add(p.id)}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-navy-300 hover:bg-navy-50/40"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{p.name}</span>
                  <span className="text-xs text-slate-500">
                    {tzs(priceAt(p, branchId))} · {t('sales.available', { n: num(qtyOf(p.id)) })}
                  </span>
                </span>
                <Plus className="size-4 shrink-0 text-navy-600" />
              </button>
            ))}
            {!found.length && <p className="col-span-full py-4 text-center text-sm text-slate-500">{q.trim() ? t('common.noResults') : t('debts.w.typeToSearch')}</p>}
          </div>
          {lines.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-[12px] font-semibold text-slate-700">
                    <th className="px-3 py-2">{t('debts.w.product')}</th>
                    <th className="px-3 py-2 text-center">{t('debts.w.qty')}</th>
                    <th className="px-3 py-2 text-right">{t('debts.w.price')}</th>
                    <th className="px-3 py-2 text-right">{t('common.amount')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l) => (
                    <tr key={l.productId}>
                      <td className="px-3 py-2 font-medium text-slate-900">{L.product(l.productId)?.name}</td>
                      <td className="px-3 py-2">
                        {byArea(l.productId) ? (
                          <div className="text-center">
                            <div className="flex items-center justify-center gap-1">
                              <span className="overflow-hidden rounded border border-slate-200">
                                <QtyInput value={l.width ?? 0} max={Infinity} onCommit={(n) => setLine(l.productId, { width: n })} />
                              </span>
                              <span className="text-slate-400">×</span>
                              <span className="overflow-hidden rounded border border-slate-200">
                                <QtyInput value={l.length ?? 0} max={Infinity} onCommit={(n) => setLine(l.productId, { length: n })} />
                              </span>
                              <span className="text-xs text-slate-500">m</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-500">
                              {t('sales.width')} × {t('sales.length')} = {num(l.qty)} m²
                            </p>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              className="grid size-7 cursor-pointer place-items-center rounded border border-slate-200"
                              onClick={() => l.qty > 1 && setLine(l.productId, { qty: Math.round((l.qty - 1) * 100) / 100 })}
                            >
                              <Minus className="size-3.5" />
                            </button>
                            <span className="overflow-hidden rounded border border-slate-200">
                              <QtyInput value={l.qty} max={Infinity} onCommit={(n) => setLine(l.productId, { qty: n })} />
                            </span>
                            <button type="button" className="grid size-7 cursor-pointer place-items-center rounded border border-slate-200" onClick={() => setLine(l.productId, { qty: l.qty + 1 })}>
                              <Plus className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <AmountInput value={String(l.price)} onValueChange={(v) => setLine(l.productId, { price: Number(v) || 0 })} className="tabular ml-auto h-8 w-28 text-right" />
                      </td>
                      <td className="tabular px-3 py-2 text-right font-medium">{num(Math.round(l.qty * l.price))}</td>
                      <td className="px-2">
                        <button
                          type="button"
                          className="cursor-pointer text-slate-400 hover:text-red-600"
                          onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}
                          aria-label={t('common.delete')}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line bg-slate-50 px-3 py-2.5 text-sm">
                <label className="flex items-center gap-2 text-slate-600">
                  {t('sales.discount')}
                  <AmountInput value={discount} onValueChange={setDiscount} placeholder="0" className="tabular h-8 w-28 text-right" />
                </label>
                <span className="font-semibold text-slate-900">
                  {t('debts.total')}: <span className="tabular text-navy-900">{tzs(total)}</span>
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 1 &&
        (newCust ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-slate-600 sm:col-span-2">{t('debts.w.newCustomerHelp')}</p>
            <Field label={t('debts.w.custName')} required className="sm:col-span-2">
              <Input autoFocus value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} placeholder={t('debts.w.custNamePh')} />
            </Field>
            <Field label={t('debts.w.phone')}>
              <Input value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} inputMode="tel" />
            </Field>
            <Field label={t('debts.w.address')}>
              <Input value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })} />
            </Field>
            <button type="button" className="cursor-pointer text-left text-sm font-medium text-navy-700 hover:underline sm:col-span-2" onClick={() => setNewCust(null)}>
              ← {t('debts.w.pickExisting')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
                <Input autoFocus value={cq} onChange={(e) => setCq(e.target.value)} placeholder={t('debts.w.searchCustomer')} className="pl-9" />
              </div>
              <Button variant="outline" icon={UserPlus} onClick={() => setNewCust({ name: cq, phone: '', address: '' })}>
                {t('debts.w.newCustomer')}
              </Button>
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {custFound.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCustomerId(c.id)
                    setError('')
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm',
                    customerId === c.id ? 'border-navy-700 bg-navy-50 ring-1 ring-navy-700' : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <span>
                    <span className="block font-medium text-slate-900">{c.name}</span>
                    <span className="text-xs text-slate-500">{[c.phone, c.address].filter(Boolean).join(' · ')}</span>
                  </span>
                  {customerId === c.id && <Check className="size-4 text-navy-700" />}
                </button>
              ))}
              {!custFound.length && <p className="py-4 text-center text-sm text-slate-500">{t('debts.w.noCustomer')}</p>}
            </div>
          </div>
        ))}

      {step === 2 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('debts.dueDate')}
            required
            hint={dueDate ? t('debts.w.daysFromNow', { n: Math.round((new Date(`${dueDate}T12:00:00`).getTime() - new Date(`${isoDay(new Date())}T12:00:00`).getTime()) / 86400000) }) : undefined}
          >
            <Input autoFocus type="date" min={isoDay(new Date())} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label={t('debts.note')}>
            <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('debts.notePh')} />
          </Field>
          <div className="rounded-xl border border-line bg-slate-50/70 p-4 text-sm sm:col-span-2">
            <p className="mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('debts.w.summary')}</p>
            <div className="flex justify-between py-0.5">
              <span className="text-slate-600">{t('debts.customer')}</span>
              <span className="font-medium text-slate-900">{L.customer(customerId)?.name}</span>
            </div>
            {lines.map((l) => (
              <div key={l.productId} className="flex justify-between py-0.5">
                <span className="text-slate-600">
                  {L.product(l.productId)?.name} × {qtyText(l)}
                </span>
                <span className="tabular text-slate-900">{num(Math.round(l.qty * l.price))}</span>
              </div>
            ))}
            {disc > 0 && (
              <div className="flex justify-between py-0.5">
                <span className="text-slate-600">{t('sales.discount')}</span>
                <span className="tabular text-red-600">−{num(disc)}</span>
              </div>
            )}
            <div className="mt-2 flex justify-between border-t border-line pt-2 text-base font-semibold">
              <span>{t('debts.total')}</span>
              <span className="tabular text-navy-900">{tzs(total)}</span>
            </div>
          </div>
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-[13px] text-sky-900 sm:col-span-2">{t('debts.posHelp')}</p>
        </div>
      )}

      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
    </Modal>
  )
}
