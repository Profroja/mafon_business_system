import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ImagePlus, Save, Sparkles, Trash2 } from 'lucide-react'
import { toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui/primitives'
import { ProductThumb } from '@/components/domain'
import { useData } from '@/store/data'
import { useCurrentUser, useScopeBranch } from '@/store/session'
import { loc } from '@/i18n'
import type { Product } from '@/data/types'
import { cn, tzs } from '@/lib/utils'

type FormState = {
  name: string
  sku: string
  categoryId: string
  description: string
  unitId: string
  buyPrice: string
  sellPrice: string
  minStock: string
  image: string | null
  initialBranch: string
  initialQty: string
}

function Section({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <Card>
      <div className="border-b border-line px-6 py-4">
        <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
        <p className="text-[13px] text-slate-500">{subtitle}</p>
      </div>
      <div className="grid gap-4 p-6 sm:grid-cols-2">{children}</div>
    </Card>
  )
}

export default function ProductForm() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const products = useData((s) => s.products)
  const categories = useData((s) => s.categories)
  const units = useData((s) => s.units)
  const branches = useData((s) => s.branches)
  const addProduct = useData((s) => s.addProduct)
  const updateProduct = useData((s) => s.updateProduct)
  const existing = products.find((p) => p.id === id)
  const fileRef = useRef<HTMLInputElement>(null)

  const [f, setF] = useState<FormState>(() => ({
    name: existing?.name ?? '',
    sku: existing?.sku ?? '',
    categoryId: existing?.categoryId ?? '',
    description: existing?.description ?? '',
    unitId: existing?.unitId ?? units[0]?.id ?? '',
    buyPrice: existing ? String(existing.buyPrice) : '',
    sellPrice: existing ? String(existing.sellPrice) : '',
    minStock: existing ? String(existing.minStock) : '20',
    image: existing?.image ?? null,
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

  const generateSku = () => {
    const c = categories.find((x) => x.id === f.categoryId)
    const prefix = (c ? loc(c.name) : f.name || 'BDH').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'BDH'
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
    else if (products.some((p) => p.sku.toLowerCase() === f.sku.trim().toLowerCase() && p.id !== existing?.id)) errs.sku = t('validation.skuExists')
    if (!f.categoryId) errs.categoryId = t('validation.required')
    if (!f.unitId) errs.unitId = t('validation.required')
    if (!(buy > 0)) errs.buyPrice = t('validation.positive')
    if (!(sell > 0)) errs.sellPrice = t('validation.positive')
    if (f.minStock === '' || Number(f.minStock) < 0) errs.minStock = t('validation.required')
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
      description: f.description.trim(),
      image: f.image,
    }
    setBusy(true)
    try {
      if (existing) {
        await updateProduct(existing.id, data)
        toast.success(t('product.updated', { name: data.name }))
      } else {
        await addProduct(data, Number(f.initialQty) > 0 && f.initialBranch ? { branchId: f.initialBranch, qty: Number(f.initialQty) } : undefined)
        toast.success(t('product.saved', { name: data.name }))
      }
      navigate('/inventory')
    } catch (err) {
      setErrors(fieldErrors(err) as typeof errors)
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  const preview: Product = {
    id: 'preview',
    sku: f.sku || 'SKU-000',
    name: f.name || t('inventory.name'),
    categoryId: f.categoryId || 'c1',
    unitId: f.unitId,
    buyPrice: buy,
    sellPrice: sell,
    minStock: Number(f.minStock) || 0,
    description: f.description,
    image: f.image,
    createdAt: '',
  }

  return (
    <form onSubmit={submit} noValidate>
      <button type="button" onClick={() => navigate('/inventory')} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" />
        {t('nav.inventory')}
      </button>
      <PageHeader
        title={existing ? t('product.editTitle') : t('product.newTitle')}
        subtitle={existing ? existing.sku : t('product.newSub')}
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => navigate('/inventory')}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" icon={Save} loading={busy}>
              {t('product.save')}
            </Button>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Section title={t('product.basics')} subtitle={t('product.basicsSub')}>
            <Field label={t('inventory.name')} required error={errors.name} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={t('product.namePh')} invalid={!!errors.name} />
            </Field>
            <Field label={t('product.skuLabel')} required error={errors.sku}>
              <div className="flex gap-2">
                <Input value={f.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} placeholder={t('product.skuPh')} invalid={!!errors.sku} className="font-mono" />
                <Button type="button" variant="secondary" icon={Sparkles} onClick={generateSku}>
                  {t('product.generate')}
                </Button>
              </div>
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
            <Field label={t('product.description')} className="sm:col-span-2">
              <Textarea value={f.description} onChange={(e) => set('description', e.target.value)} placeholder={t('product.descriptionPh')} />
            </Field>
          </Section>

          <Section title={t('product.pricing')} subtitle={t('product.pricingSub')}>
            <Field label={t('inventory.unit')} required error={errors.unitId} className="sm:col-span-2">
              <div className="flex flex-wrap gap-2">
                {units.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => set('unitId', u.id)}
                    className={cn(
                      'cursor-pointer rounded-lg border px-3.5 py-2 text-[13px] font-medium transition',
                      f.unitId === u.id ? 'border-navy-700 bg-navy-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                    )}
                  >
                    {loc(u.name)}
                  </button>
                ))}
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
          </Section>

          <Section title={t('product.stockSettings')} subtitle={t('product.stockSettingsSub')}>
            <Field label={t('inventory.minStock')} required error={errors.minStock}>
              <Input type="number" min={0} value={f.minStock} onChange={(e) => set('minStock', e.target.value)} suffix={loc(units.find((u) => u.id === f.unitId)?.name)} className="tabular" />
            </Field>
            <div className="hidden sm:block" />
            {!existing && branches.length > 0 && (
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
                  <Input type="number" min={0} value={f.initialQty} onChange={(e) => set('initialQty', e.target.value)} placeholder="0" className="tabular" />
                </Field>
              </>
            )}
          </Section>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h3 className="text-[15px] font-semibold text-slate-900">{t('product.image')}</h3>
            <p className="mb-4 text-[13px] text-slate-500">{t('product.imageSub')}</p>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => onImage(e.target.files?.[0])} />
            {f.image ? (
              <div>
                <img src={f.image} alt="" className="aspect-square w-full rounded-xl object-cover ring-1 ring-line" />
                <div className="mt-3 flex gap-2">
                  <Button type="button" variant="secondary" size="sm" icon={ImagePlus} onClick={() => fileRef.current?.click()} className="flex-1">
                    {t('product.change')}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" icon={Trash2} onClick={() => set('image', null)} className="text-red-600 hover:bg-red-50 hover:text-red-700">
                    {t('product.remove')}
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  onImage(e.dataTransfer.files?.[0])
                }}
                className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 text-slate-500 transition hover:border-navy-300 hover:bg-navy-50/40"
              >
                <span className="grid size-11 place-items-center rounded-full bg-white shadow-sm ring-1 ring-line">
                  <ImagePlus className="size-5 text-navy-600" />
                </span>
                <span className="text-[13px] font-medium text-navy-800">{t('product.upload')}</span>
                <span className="text-xs">PNG, JPG · ≤ 2 MB</span>
              </button>
            )}
          </Card>

          <Card className="p-5 lg:sticky lg:top-24">
            <p className="mb-3 text-xs font-semibold tracking-wide text-slate-400 uppercase">{t('product.preview')}</p>
            <div className="rounded-xl border border-line p-3.5">
              <div className="flex items-start gap-3">
                <ProductThumb product={preview} />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-slate-900">{preview.name}</p>
                  <p className="font-mono text-[11.5px] text-slate-400">{preview.sku}</p>
                </div>
              </div>
              <div className="mt-3 flex items-end justify-between">
                <p className="text-base font-semibold text-navy-900">{tzs(sell)}</p>
                <p className="text-xs text-slate-500">/ {loc(units.find((u) => u.id === f.unitId)?.name).toLowerCase()}</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </form>
  )
}
