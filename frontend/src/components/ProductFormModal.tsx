import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ImagePlus, Plus, Save, Trash2, Warehouse, X } from 'lucide-react'
import { infoAlert, toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { AmountInput, Button, Field, Input, Select } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { useData } from '@/store/data'
import { abilities, useCurrentUser } from '@/store/session'
import { loc } from '@/i18n'
import type { Product } from '@/data/types'
import { cn, tzs } from '@/lib/utils'

/** Minimum stock level given to every new product (the field is not shown in the form). */
const DEFAULT_MIN_STOCK = 3

type FormState = {
  name: string
  categoryId: string
  unitId: string
  buyPrice: string
  sellPrice: string
  minStock: string
  image: string | null
  initialBranch: string
  initialQty: string
  isService: boolean
}

/** "Add New Product" / "Edit Product" popup, opened from the Products & Stock page. */
export function ProductFormModal({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  // only the General Manager and the Accountant set prices; others register the goods and the manager prices them
  const canPrice = abilities.setPrices(user.role)
  const categories = useData((s) => s.categories)
  const units = useData((s) => s.units)
  const branches = useData((s) => s.branches)
  // opening stock goes into the main store for the General Manager and main-store staff, otherwise into the user's own branch
  const mainStore = branches.find((b) => b.type === 'main')
  const stockBranch = user.role === 'admin' ? mainStore : (branches.find((b) => b.id === user.branchId) ?? undefined)
  const canStockMain = !!stockBranch
  const addProduct = useData((s) => s.addProduct)
  const addUnit = useData((s) => s.addUnit)
  const [newUnit, setNewUnit] = useState<string | null>(null) // the name being typed for a missing unit
  const [savingUnit, setSavingUnit] = useState(false)
  const updateProduct = useData((s) => s.updateProduct)
  const fileRef = useRef<HTMLInputElement>(null)

  const [f, setF] = useState<FormState>(() => ({
    name: product?.name ?? '',
    categoryId: product?.categoryId ?? '',
    unitId: product?.unitId ?? units[0]?.id ?? '',
    buyPrice: product ? String(product.buyPrice) : '',
    sellPrice: product ? String(product.sellPrice) : '',
    minStock: product ? String(product.minStock) : String(DEFAULT_MIN_STOCK),
    image: product?.image ?? null,
    initialBranch: stockBranch?.id ?? '',
    initialQty: '',
    isService: product?.isService ?? false,
  }))
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    setErrors((e) => ({ ...e, [k]: undefined }))
  }

  const buy = Number(f.buyPrice) || 0
  const sell = Number(f.sellPrice) || 0
  const margin = sell - buy
  const unitName = loc(units.find((u) => u.id === f.unitId)?.name)

  // add a unit that is missing from the list, then choose it
  const saveUnit = async () => {
    const name = (newUnit ?? '').trim()
    if (!name) return
    const same = units.find((u) => [u.name.sw, u.name.en].some((n) => n.toLowerCase() === name.toLowerCase()))
    if (same) {
      set('unitId', same.id)
      setNewUnit(null)
      return
    }
    setSavingUnit(true)
    try {
      const u = await addUnit({ name: { sw: name, en: name } })
      set('unitId', u.id)
      setNewUnit(null)
      toast.success(t('product.unitAdded', { name }))
    } catch (err) {
      toastError(err)
    } finally {
      setSavingUnit(false)
    }
  }

  const onImage = (file?: File) => {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return toast.error(t('product.imageSub'))
    const r = new FileReader()
    r.onload = () => set('image', String(r.result))
    r.readAsDataURL(file)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!f.name.trim()) errs.name = t('validation.required')
    if (!f.categoryId) errs.categoryId = t('validation.required')
    if (!f.unitId) errs.unitId = t('validation.required')
    if (canPrice && !f.isService && !(buy > 0)) errs.buyPrice = t('validation.positive')
    if (canPrice && !f.isService && !(sell > 0)) errs.sellPrice = t('validation.positive')
    setErrors(errs)
    if (Object.keys(errs).length) return toast.error(t('validation.fixErrors'))

    const data: Omit<Product, 'id' | 'createdAt'> = {
      name: f.name.trim(),
      sku: product?.sku ?? '', // a new product gets its code from the server
      categoryId: f.categoryId,
      unitId: f.unitId,
      buyPrice: f.isService ? 0 : buy,
      sellPrice: f.isService ? 0 : sell,
      isService: f.isService,
      minStock: Number(f.minStock),
      description: product?.description ?? '',
      image: f.image,
    }
    setBusy(true)
    try {
      if (product) {
        await updateProduct(product.id, data)
        toast.success(t('product.updated', { name: data.name }))
      } else {
        await addProduct(data, !f.isService && Number(f.initialQty) > 0 && f.initialBranch ? { branchId: f.initialBranch, qty: Number(f.initialQty) } : undefined)
        toast.success(t('product.saved', { name: data.name }))
        if (!canPrice) {
          onClose()
          await infoAlert({ title: t('prices.waitTitle'), text: t('prices.waitText', { name: data.name }) })
          return
        }
      }
      onClose()
    } catch (err) {
      setErrors(fieldErrors(err) as typeof errors)
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={product ? t('product.editTitle') : t('product.newTitle')}
      subtitle={product ? product.name : t('product.newSub')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="product-form" icon={Save} loading={busy}>
            {t('product.save')}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label={t('inventory.name')} required error={errors.name} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={t('product.namePh')} invalid={!!errors.name} autoFocus />
        </Field>
        <Field label={t('inventory.category')} required error={errors.categoryId}>
          <Select value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)} invalid={!!errors.categoryId}>
            <option value="">{t('product.choose')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {loc(c.name)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('inventory.unit')} required error={errors.unitId} hint={newUnit === null ? undefined : t('product.newUnitHint')}>
          {newUnit === null ? (
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Select value={f.unitId} onChange={(e) => set('unitId', e.target.value)} invalid={!!errors.unitId}>
                  <option value="">{t('product.choose')}</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {loc(u.name)}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="button" variant="secondary" icon={Plus} className="w-10 shrink-0 px-0" onClick={() => setNewUnit('')} title={t('product.addUnit')} aria-label={t('product.addUnit')} />
            </div>
          ) : (
            <div className="flex gap-2">
              <Input
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                placeholder={t('product.newUnitPh')}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void saveUnit()
                  } else if (e.key === 'Escape') {
                    e.stopPropagation()
                    setNewUnit(null)
                  }
                }}
              />
              <Button type="button" icon={Check} loading={savingUnit} onClick={() => void saveUnit()} title={t('common.save')} aria-label={t('common.save')} />
              <Button type="button" variant="secondary" icon={X} onClick={() => setNewUnit(null)} title={t('common.cancel')} aria-label={t('common.cancel')} />
            </div>
          )}
        </Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-slate-50 px-4 py-3 sm:col-span-2">
          <input type="checkbox" checked={f.isService} onChange={(e) => set('isService', e.target.checked)} className="mt-0.5 size-4 accent-navy-800" />
          <span>
            <span className="block text-sm font-semibold text-slate-800">{t('product.isService')}</span>
            <span className="block text-xs text-slate-500">{t('product.isServiceHint')}</span>
          </span>
        </label>
        {canPrice && !f.isService && (
          <>
            <Field label={t('inventory.buyPrice')} required error={errors.buyPrice}>
              <AmountInput value={f.buyPrice} onValueChange={(v) => set('buyPrice', v)} placeholder="0" suffix="TZS" invalid={!!errors.buyPrice} className="tabular" />
            </Field>
            <Field
              label={t('inventory.sellPrice')}
              required
              error={errors.sellPrice}
              hint={sell > 0 && buy > 0 && sell < buy ? <span className="text-amber-700">{t('validation.sellBelowBuy')}</span> : undefined}
            >
              <AmountInput value={f.sellPrice} onValueChange={(v) => set('sellPrice', v)} placeholder="0" suffix="TZS" invalid={!!errors.sellPrice} className="tabular" />
            </Field>
            {buy > 0 && sell > 0 && (
              <div className={cn('flex items-center justify-between rounded-xl px-4 py-3 text-sm sm:col-span-2', margin >= 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>
                <span>{t('product.marginLabel')}</span>
                <span className="font-semibold">
                  {tzs(margin)} · {((margin / sell) * 100).toFixed(1)}%
                </span>
              </div>
            )}
          </>
        )}
        {!canPrice && !f.isService && <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800 sm:col-span-2">{t('prices.managerSets')}</p>}

        {!product && canStockMain && !f.isService && (
          <>
            <Field label={t('product.initialBranch')}>
              <div className="flex h-10 items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 text-sm">
                <Warehouse className="size-4 shrink-0 text-navy-700" />
                {stockBranch!.type === 'main' && <span className="font-semibold text-navy-900">{t('branches.mainStore')}</span>}
                <span className={stockBranch!.type === 'main' ? 'truncate text-slate-600' : 'truncate font-semibold text-navy-900'}>
                  {stockBranch!.type === 'main' ? '– ' : ''}
                  {stockBranch!.name}
                </span>
              </div>
            </Field>
            <Field label={t('product.initialStock')} hint={t('common.optional')}>
              <AmountInput decimals value={f.initialQty} onValueChange={(v) => set('initialQty', v)} placeholder="0" suffix={unitName} className="tabular" />
            </Field>
          </>
        )}

        <Field label={t('product.image')} hint={t('product.imageSub')} className="sm:col-span-2">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => onImage(e.target.files?.[0])} />
          <div className="flex items-center gap-3">
            {f.image ? (
              <img src={f.image} alt="" className="size-16 rounded-xl object-cover ring-1 ring-line" />
            ) : (
              <span className="grid size-16 place-items-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400">
                <ImagePlus className="size-5" />
              </span>
            )}
            <Button type="button" variant="secondary" size="sm" icon={ImagePlus} onClick={() => fileRef.current?.click()}>
              {f.image ? t('product.change') : t('product.upload')}
            </Button>
            {f.image && (
              <Button type="button" variant="ghost" size="sm" icon={Trash2} onClick={() => set('image', null)} className="text-red-600 hover:bg-red-50 hover:text-red-700">
                {t('product.remove')}
              </Button>
            )}
          </div>
        </Field>
      </form>
    </Modal>
  )
}
