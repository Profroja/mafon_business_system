import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, Trash2 } from 'lucide-react'
import { AmountInput, Button, Field, Input, Select } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { ReasonField, reasonOk } from '@/components/EditLog'
import { useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { toast } from '@/lib/alert'
import { toastError } from '@/lib/errors'
import { loc } from '@/i18n'
import { cn, isoDay, num, priceAt, tzs } from '@/lib/utils'
import { SplitPayInput, fromSplits, splitOk, toSplits, type SplitRow } from '@/components/SplitPay'
import type { PaymentMethod, Sale } from '@/data/types'

const METHODS: PaymentMethod[] = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank', 'split']
type Line = { productId: string; qty: string; price: string; width?: string; length?: string; note?: string }

/** General Manager / Supervisor: change a recorded sale (goods returned, wrong price...). A reason is required. */
export function EditSaleModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const customers = useData((s) => s.customers)
  const closings = useData((s) => s.closings)
  const editSale = useData((s) => s.editSale)

  const [lines, setLines] = useState<Line[]>(
    sale.items.map((i) => ({ productId: i.productId, qty: String(i.qty), price: String(i.price), ...(i.width ? { width: String(i.width), length: String(i.length ?? '') } : {}), note: i.note ?? '' })),
  )
  const [discount, setDiscount] = useState(String(sale.discount || ''))
  const [method, setMethod] = useState<PaymentMethod>(sale.paymentMethod)
  const [reference, setReference] = useState(sale.reference)
  const [split, setSplit] = useState<SplitRow[]>(() => fromSplits(sale.splits))
  const [customerId, setCustomerId] = useState(sale.customerId ?? '')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  /** what can be sold: today's stock at the branch plus what this sale already holds */
  const avail = (pid: string) =>
    (products.find((p) => p.id === pid)?.isService ? Infinity : 0) +
    (stock.find((s) => s.productId === pid && s.branchId === sale.branchId)?.qty ?? 0) +
    sale.items.filter((i) => i.productId === pid).reduce((a, i) => a + i.qty, 0)
  const workshopSale = sale.items.every((i) => L.product(i.productId)?.isService)
  const addable = useMemo(
    () => products.filter((p) => !!p.isService === workshopSale && !lines.some((l) => l.productId === p.id) && avail(p.id) > 0).sort((a, b) => a.name.localeCompare(b.name)),
    [products, lines, stock], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const subtotal = lines.reduce((a, l) => a + Math.round(Number(l.qty || 0) * Number(l.price || 0)), 0)
  const disc = Number(discount || 0)
  const total = Math.max(0, subtotal - disc)
  const dayClosed = closings.some((c) => c.branchId === sale.branchId && c.day === isoDay(new Date(sale.date)))

  const units = useData((s) => s.units)
  const byArea = (pid: string) => !!units.find((u) => u.id === L.product(pid)?.unitId)?.byArea
  // sold by measurement: the quantity is width x length (m2)
  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l
        const n = { ...l, ...patch }
        return byArea(n.productId) && (patch.width !== undefined || patch.length !== undefined) ? { ...n, qty: String(Math.round((Number(n.width) || 0) * (Number(n.length) || 0) * 100) / 100) } : n
      }),
    )

  const save = async () => {
    const e: Record<string, string> = {}
    if (!lines.length) e.lines = t('errors.sale_empty')
    lines.forEach((l, i) => {
      if (!(Number(l.qty) > 0)) e[`q${i}`] = t('validation.positive')
      else if (Number(l.qty) > avail(l.productId)) e[`q${i}`] = t('sales.available', { n: num(avail(l.productId)) })
      if (!(Number(l.price) > 0)) e[`p${i}`] = t('validation.positive')
    })
    if (disc > subtotal) e.discount = t('sales.exceedsDiscount')
    if (method === 'split' && !splitOk(split, total)) e.split = t('split.mustMatch')
    if (!reasonOk(reason)) e.reason = t('edits.reasonRequired')
    setErrors(e)
    if (Object.keys(e).length) return
    const unchanged =
      JSON.stringify(lines.map((l) => [l.productId, Number(l.qty), Number(l.price)])) === JSON.stringify(sale.items.map((i) => [i.productId, i.qty, i.price])) &&
      JSON.stringify(lines.map((l) => [Number(l.width || 0), Number(l.length || 0)])) === JSON.stringify(sale.items.map((i) => [i.width ?? 0, i.length ?? 0])) &&
      disc === sale.discount &&
      method === sale.paymentMethod &&
      (method !== 'split' || JSON.stringify(toSplits(split)) === JSON.stringify(sale.splits ?? [])) &&
      (method === 'cash' || reference === sale.reference) &&
      (customerId || null) === sale.customerId
    if (unchanged) return toast.error(t('edits.noChange'))
    setBusy(true)
    try {
      await editSale(sale.id, {
        items: lines.map((l) => ({
          productId: l.productId,
          qty: Number(l.qty),
          price: Number(l.price),
          ...(byArea(l.productId) ? { width: Number(l.width), length: Number(l.length) } : {}),
          ...(l.note ? { note: l.note } : {}),
        })),
        discount: disc,
        paymentMethod: method,
        reference: method === 'cash' || method === 'split' ? '' : reference.trim(),
        ...(method === 'split' ? { splits: toSplits(split) } : {}),
        customerId: customerId || null,
        reason: reason.trim(),
      })
      toast.success(t('edits.saved', { receipt: sale.receiptNo }))
      onClose()
    } catch (err) {
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      centered
      size="lg"
      onClose={onClose}
      title={t('edits.editSaleTitle', { receipt: sale.receiptNo })}
      subtitle={t('edits.editSaleSub')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon={Save} loading={busy} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {dayClosed && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{t('edits.closedDayNote')}</p>}

      <div className="overflow-hidden rounded-xl border border-line">
        <table className="w-full text-[13px]">
          <thead className="bg-slate-100/80 text-left text-[12px] font-semibold text-slate-700">
            <tr>
              <th className="px-3 py-2">{t('edits.product')}</th>
              <th className="w-28 px-2 py-2 text-right">{t('edits.qty')}</th>
              <th className="w-32 px-2 py-2 text-right">{t('edits.price')}</th>
              <th className="w-28 px-2 py-2 text-right">{t('edits.lineTotal')}</th>
              <th className="w-10 px-2 py-2">
                <span className="sr-only">{t('common.delete')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => {
              const p = L.product(l.productId)
              return (
                <tr key={`${l.productId}-${i}`} className="align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-slate-900">{p?.name ?? '—'}</p>
                    <p className="text-xs text-slate-400">
                      {p?.isService ? l.note || t('sales.serviceTag') : `${t('sales.available', { n: num(avail(l.productId)) })} · ${loc(L.unit(p?.unitId ?? '')?.name).toLowerCase()}`}
                    </p>
                  </td>
                  <td className="px-2 py-2">
                    {byArea(l.productId) ? (
                      <div>
                        <div className="flex items-center gap-1">
                          <AmountInput
                            decimals
                            value={l.width ?? ''}
                            onValueChange={(v) => set(i, { width: v })}
                            placeholder={t('sales.width')}
                            invalid={!!errors[`q${i}`]}
                            className="tabular h-9 text-right"
                          />
                          <span className="text-slate-400">×</span>
                          <AmountInput
                            decimals
                            value={l.length ?? ''}
                            onValueChange={(v) => set(i, { length: v })}
                            placeholder={t('sales.length')}
                            invalid={!!errors[`q${i}`]}
                            className="tabular h-9 text-right"
                          />
                        </div>
                        <p className="mt-1 text-right text-[11px] text-slate-500">= {num(Number(l.qty) || 0)} m²</p>
                      </div>
                    ) : (
                      <AmountInput decimals value={l.qty} onValueChange={(v) => set(i, { qty: v })} invalid={!!errors[`q${i}`]} className="tabular h-9 text-right" />
                    )}
                    {errors[`q${i}`] && <p className="mt-1 text-right text-[11px] text-red-600">{errors[`q${i}`]}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <AmountInput value={l.price} onValueChange={(v) => set(i, { price: v })} invalid={!!errors[`p${i}`]} className="tabular h-9 text-right" />
                  </td>
                  <td className="tabular px-2 py-4 text-right font-semibold text-slate-900">{num(Math.round(Number(l.qty || 0) * Number(l.price || 0)))}</td>
                  <td className="px-2 py-2">
                    <button
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                      title={t('common.delete')}
                      className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="border-t border-line bg-slate-50/60 px-3 py-2.5">
          <Select
            value=""
            onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value)
              if (p)
                setLines((ls) => [
                  ...ls,
                  byArea(p.id)
                    ? { productId: p.id, qty: '0', price: String(priceAt(p, sale.branchId)), width: '', length: '' }
                    : { productId: p.id, qty: '1', price: String(priceAt(p, sale.branchId)) },
                ])
            }}
            className="h-9 sm:max-w-sm"
          >
            <option value="">+ {t('edits.addProduct')}</option>
            {addable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {tzs(priceAt(p, sale.branchId))}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {errors.lines && <p className="mt-2 text-[13px] text-red-600">{errors.lines}</p>}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label={t('sales.discount')} error={errors.discount}>
          <AmountInput value={discount} onValueChange={setDiscount} placeholder="0" suffix="TZS" invalid={!!errors.discount} className="tabular" />
        </Field>
        <Field label={t('sales.customer')}>
          <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">{t('sales.walkIn')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.phone}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('sales.paymentMethod')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {(sale.paymentMethod === 'credit' ? (['credit'] as PaymentMethod[]) : METHODS).map((m) => (
              <option key={m} value={m}>
                {t(`payment.${m}`)}
              </option>
            ))}
          </Select>
        </Field>
        {method === 'split' && (
          <div className="sm:col-span-2">
            <SplitPayInput rows={split} onChange={setSplit} total={total} />
            {errors.split && <p className="mt-1 text-[13px] text-red-600">{errors.split}</p>}
          </div>
        )}
        {method !== 'cash' && method !== 'split' && (
          <Field label={t('sales.reference')}>
            <Input value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={t('sales.referencePh')} />
          </Field>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 rounded-xl bg-slate-50 px-4 py-3 text-sm">
        <span className="text-slate-500">
          {t('edits.oldTotal')}: <span className="tabular font-medium text-slate-700">{tzs(sale.total)}</span>
        </span>
        <span className="text-slate-700">
          {t('edits.newTotal')}: <span className={cn('tabular text-lg font-bold', total !== sale.total ? 'text-navy-900' : 'text-slate-900')}>{tzs(total)}</span>
        </span>
      </div>

      <div className="mt-4">
        <ReasonField
          value={reason}
          onChange={(v) => {
            setReason(v)
            setErrors((e) => ({ ...e, reason: '' }))
          }}
          error={errors.reason}
        />
      </div>
    </Modal>
  )
}
