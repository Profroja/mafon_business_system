import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AmountInput, Button, Field, Input, Select } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { loc } from '@/i18n'
import { num } from '@/lib/utils'
import { stockFigures, type Product } from '@/data/types'

/** "Add Quantity": more of an existing product arrived at a store. Raises Initial Stock and Remaining. */
export function AddQuantityModal({ product, branchId: fixed, onClose }: { product: Product; branchId: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const branches = useData((s) => s.branches)
  // From the All Branches view the user picks which store received the goods
  const [branchId, setBranchId] = useState(fixed ?? branches[0]?.id ?? '')
  const addStock = useData((s) => s.addStock)
  const level = useData((s) => s.stock.find((x) => x.productId === product.id && x.branchId === branchId))
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const f = stockFigures(level)
  const unit = loc(L.unit(product.unitId)?.name)
  const n = Number(qty)

  const submit = async () => {
    if (!(n > 0)) return setError(t('validation.positive'))
    setBusy(true)
    try {
      await addStock({ productId: product.id, branchId, qty: n, note: note.trim() })
      toast.success(t('stock.addedTitle', { qty: num(n), name: product.name }))
      onClose()
    } catch (err) {
      setError(fieldErrors(err).qty ?? '')
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('stock.addQty')}
      subtitle={fixed ? `${product.name} · ${L.branch(branchId)?.name ?? ''}` : product.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('stock.addQty')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixed && (
          <Field label={t('common.branch')} required>
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center">
          {(['initial', 'transferred', 'sold', 'remaining'] as const).map((k) => (
            <div key={k}>
              <p className="text-[11.5px] text-slate-500">{t(`stock.${k}`)}</p>
              <p className="tabular text-base font-semibold text-slate-900">{num(f[k])}</p>
            </div>
          ))}
        </div>
        <Field label={t('stock.qtyToAdd')} required error={error} hint={n > 0 ? t('stock.afterAdding', { initial: num(f.initial + n), remaining: num(f.remaining + n), unit }) : unit}>
          <AmountInput
            decimals
            autoFocus
            value={qty}
            onValueChange={(v) => {
              setQty(v)
              setError('')
            }}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
            className="tabular"
            invalid={!!error}
          />
        </Field>
        <Field label={t('stock.addNote')} hint={t('common.optional')}>
          <Input value={note} maxLength={40} onChange={(e) => setNote(e.target.value)} placeholder={t('stock.addNotePh')} />
        </Field>
      </div>
    </Modal>
  )
}
