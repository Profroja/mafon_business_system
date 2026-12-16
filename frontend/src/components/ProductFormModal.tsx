import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Save, Sparkles, Trash2 } from 'lucide-react'
import { toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { Button, Field, Input, Select } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { useData } from '@/store/data'
import { useCurrentUser, useScopeBranch } from '@/store/session'
import { loc } from '@/i18n'
import type { Product } from '@/data/types'
import { cn, tzs } from '@/lib/utils'

/** Minimum stock level given to every new product (the field is not shown in the form). */
const DEFAULT_MIN_STOCK = 3

type FormState = {
  name: string
  sku: string
  categoryId: string
  unitId: string
  buyPrice: string
  sellPrice: string
  minStock: string
  image: string | null
  initialBranch: string
  initialQty: string
}

/** "Add New Product" / "Edit Product" popup, opened from the Products & Stock page. */
export function ProductFormModal({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const products = useData((s) => s.products)
  const categories = useData((s) => s.categories)
  const units = useData((s) => s.units)
  const branches = useData((s) => s.branches)
  const addProduct = useData((s) => s.addProduct)
  const updateProduct = useData((s) => s.updateProduct)
  const fileRef = useRef<HTMLInputElement>(null)

  const [f, setF] = useState<FormState>(() => ({
    name: product?.name ?? '',
    sku: product?.sku ?? '',
    categoryId: product?.categoryId ?? '',
    unitId: product?.unitId ?? units[0]?.id ?? '',
    buyPrice: product ? String(product.buyPrice) : '',
    sellPrice: product ? String(product.sellPrice) : '',
    minStock: product ? String(product.minStock) : String(DEFAULT_MIN_STOCK),
    image: product?.image ?? null,
    initialBranch: scope ?? user.branchId ?? branches[0]?.id ?? '',
    initialQty: '',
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

  const generateSku = () => {
    const c = categories.find((x) => x.id === f.categoryId)
    const prefix =
      (c ? loc(c.name) : f.name || 'BDH')
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'BDH'
    const n = products.filter((p) => p.sku.startsWith(prefix)).length + 1
    set('sku', `${prefix}-${String(n).padStart(3, '0')}`)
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
    if (!f.sku.trim()) errs.sku = t('validation.required')
    else if (products.some((p) => p.sku.toLowerCase() === f.sku.trim().toLowerCase() && p.id !== product?.id)) errs.sku = t('validation.skuExists')
    if (!f.categoryId) errs.categoryId = t('validation.required')
    if (!f.unitId) errs.unitId = t('validation.required')
    if (!(buy > 0)) errs.buyPrice = t('validation.positive')
    if (!(sell > 0)) errs.sellPrice = t('validation.positive')
    setErrors(errs)
    if (Object.keys(errs).length) return toast.error(t('validation.fixErrors'))

    const data: Omit<Product, 'id' | 'createdAt'> = {
      name: f.name.trim(),
      sku: f.sku.trim().toUpperCase(),
      categoryId: f.categoryId,
      unitId: f.unitId,
      buyPrice: buy,
      sellPrice: sell,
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
        await addProduct(data, Number(f.initialQty) > 0 && f.initialBranch ? { branchId: f.initialBranch, qty: Number(f.initialQty) } : undefined)
        toast.success(t('product.saved', { name: data.name }))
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
      subtitle={product ? product.sku : t('product.newSub')}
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

        <Field label={t('inventory.unit')} required error={errors.unitId}>
          <Select value={f.unitId} onChange={(e) => set('unitId', e.target.value)} invalid={!!errors.unitId}>
            <option value="">{t('product.choose')}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {loc(u.name)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('product.skuLabel')} required error={errors.sku} className="sm:col-span-2">
          <div className="flex gap-2">
            <Input value={f.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} placeholder={t('product.skuPh')} invalid={!!errors.sku} className="font-mono" />
            <Button type="button" variant="secondary" icon={Sparkles} onClick={generateSku}>
              {t('product.generate')}
            </Button>
          </div>
        </Field>
        <Field label={t('inventory.buyPrice')} required error={errors.buyPrice}>
          <Input type="number" min={0} value={f.buyPrice} onChange={(e) => set('buyPrice', e.target.value)} placeholder="0" suffix="TZS" invalid={!!errors.buyPrice} className="tabular" />
        </Field>
        <Field
          label={t('inventory.sellPrice')}
          required
          error={errors.sellPrice}
          hint={sell > 0 && buy > 0 && sell < buy ? <span className="text-amber-700">{t('validation.sellBelowBuy')}</span> : undefined}
        >
          <Input type="number" min={0} value={f.sellPrice} onChange={(e) => set('sellPrice', e.target.value)} placeholder="0" suffix="TZS" invalid={!!errors.sellPrice} className="tabular" />
        </Field>
        {buy > 0 && sell > 0 && (
          <div className={cn('flex items-center justify-between rounded-xl px-4 py-3 text-sm sm:col-span-2', margin >= 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>
            <span>{t('product.marginLabel')}</span>
            <span className="font-semibold">
              {tzs(margin)} · {((margin / sell) * 100).toFixed(1)}%
            </span>
          </div>
        )}

        {!product && branches.length > 0 && (
          <>
            <Field label={t('product.initialBranch')} hint={t('common.optional')}>
              <Select value={f.initialBranch} onChange={(e) => set('initialBranch', e.target.value)} disabled={!!scope}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('product.initialStock')} hint={t('common.optional')}>
              <Input type="number" min={0} value={f.initialQty} onChange={(e) => set('initialQty', e.target.value)} placeholder="0" suffix={unitName} className="tabular" />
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
