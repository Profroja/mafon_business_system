import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarDays, Coins, Hammer, Plus } from 'lucide-react'
import { toast } from '@/lib/alert'
import { toastError } from '@/lib/errors'
import { AmountInput, Button, Card, CardHeader, Field, Input, PageHeader, Select } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { Modal } from '@/components/ui/overlays'
import { NoBranchesYet, PaymentLabel, useLookups } from '@/components/domain'
import { isWorkshopSale, useData } from '@/store/data'
import { canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange } from '@/lib/analytics'
import type { PaymentMethod, Product, Sale } from '@/data/types'
import { fmtDateTime, isoDay, num, tzs } from '@/lib/utils'

const METHODS: PaymentMethod[] = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']

/** Workshop: jobs without a fixed price (cutting, welding, fitting...). No stock; the price is agreed per job. */
export default function Workshop() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const products = useData((s) => s.products)
  const branches = useData((s) => s.branches)

  const [q, setQ] = useState('')
  const [range, setRange] = useState<RangeValue>(defaultRange('30'))
  const [branch, setBranch] = useState('all')
  const [recording, setRecording] = useState(false)

  const services = useMemo(() => products.filter((p) => p.isService).sort((a, b) => a.name.localeCompare(b.name)), [products])
  const jobs = useMemo(
    () => sales.filter((s) => s.status === 'completed' && isWorkshopSale(s, products) && (!scope || s.branchId === scope) && (user.role !== 'sales' || s.sellerId === user.id)),
    [sales, products, scope, user],
  )
  const jobText = (s: Sale) => s.items.map((i) => [L.product(i.productId)?.name, i.note].filter(Boolean).join(' – ')).join(', ')
  const filtered = useMemo(() => {
    const bounds = rangeBounds(range)
    const s = q.trim().toLowerCase()
    return jobs.filter(
      (j) => (!bounds || inRange(j.date, bounds)) && (branch === 'all' || j.branchId === branch) && (!s || j.receiptNo.toLowerCase().includes(s) || jobText(j).toLowerCase().includes(s)),
    )
  }, [jobs, range, branch, q]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = isoDay(new Date())
  const income = filtered.reduce((a, j) => a + j.total, 0)
  const todayIncome = jobs.filter((j) => isoDay(new Date(j.date)) === today).reduce((a, j) => a + j.total, 0)

  const canRecord = user.role !== 'admin' && canWrite(user, 'workshop') && !!user.branchId

  const columns: Column<Sale>[] = [
    { key: 'date', header: t('common.date'), render: (j) => fmtDateTime(j.date), sortValue: (j) => j.date },
    { key: 'receipt', header: t('workshop.receipt'), render: (j) => <span className="font-medium text-slate-800">{j.receiptNo}</span> },
    { key: 'job', header: t('workshop.job'), render: (j) => <span className="text-slate-700">{jobText(j)}</span> },
    ...(scope ? [] : [{ key: 'branch', header: t('common.branch'), render: (j: Sale) => L.branch(j.branchId)?.name ?? '' }]),
    { key: 'by', header: t('workshop.recordedBy'), render: (j) => L.user(j.sellerId)?.name ?? '' },
    { key: 'pay', header: t('workshop.payment'), render: (j) => <PaymentLabel method={j.paymentMethod} /> },
    { key: 'amount', header: t('common.amount'), align: 'right', render: (j) => <span className="tabular font-semibold text-slate-900">{tzs(j.total)}</span>, sortValue: (j) => j.total },
  ]

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workshop.title')}
        subtitle={t('workshop.subtitle')}
        actions={
          canRecord && (
            <Button icon={Plus} onClick={() => setRecording(true)}>
              {t('workshop.record')}
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <KpiCard label={t('workshop.income')} value={tzs(income)} icon={Coins} accent="green" foot={t('workshop.inPeriod')} />
        <KpiCard label={t('workshop.jobs')} value={num(filtered.length)} icon={Hammer} accent="navy" foot={t('workshop.inPeriod')} />
        <KpiCard label={t('workshop.today')} value={tzs(todayIncome)} icon={CalendarDays} accent="sky" />
      </div>

      <Card>
        <CardHeader icon={Hammer} title={t('workshop.history')} subtitle={t('reports.rowCount', { count: filtered.length })} />
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={t('workshop.searchPh')} className="sm:w-56" />
          <DateRangeFilter value={range} onChange={setRange} withAll />
          {!scope && (
            <FilterSelect value={branch} onChange={setBranch}>
              <option value="all">{t('common.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </FilterSelect>
          )}
        </Toolbar>
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(j) => j.id}
          pageSize={12}
          initialSort={{ key: 'date', dir: 'desc' }}
          emptyTitle={t('workshop.noJobs')}
          footLabel={t('common.total')}
          foot={{ amount: tzs(income) }}
        />
      </Card>

      {recording && <JobModal services={services} branchId={user.branchId!} onClose={() => setRecording(false)} />}
    </div>
  )
}

function JobModal({ services, branchId, onClose }: { services: Product[]; branchId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const addSale = useData((s) => s.addSale)
  const [productId, setProductId] = useState('')
  const [other, setOther] = useState('')
  const [note, setNote] = useState('')
  const [price, setPrice] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!productId) e.productId = t('validation.required')
    if (productId === 'other' && !other.trim()) e.other = t('validation.required')
    if (!note.trim()) e.note = t('validation.required')
    if (!(Number(price) > 0)) e.price = t('validation.positive')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const sale = await addSale({
        branchId,
        customerId: null,
        items: [productId === 'other' ? { serviceName: other.trim(), qty: 1, price: Number(price), note: note.trim() } : { productId, qty: 1, price: Number(price), note: note.trim() }],
        discount: 0,
        paymentMethod: method,
        reference: method === 'cash' ? '' : reference.trim(),
        status: 'completed',
      })
      if (productId === 'other') void useData.getState().refresh('products')
      toast.success(t('workshop.recorded', { receipt: sale.receiptNo }))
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
      onClose={onClose}
      title={t('workshop.record')}
      subtitle={t('workshop.recordSub')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="success" loading={busy} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('workshop.service')} required error={errors.productId}>
          <Select value={productId} onChange={(e) => setProductId(e.target.value)} invalid={!!errors.productId}>
            <option value="">{t('product.choose')}</option>
            {services.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="other">{t('workshop.other')}</option>
          </Select>
        </Field>
        {productId === 'other' && (
          <Field label={t('workshop.otherName')} required error={errors.other}>
            <Input value={other} onChange={(e) => setOther(e.target.value)} maxLength={160} placeholder={t('workshop.otherPh')} autoFocus />
          </Field>
        )}
        <Field label={t('workshop.price')} required error={errors.price}>
          <AmountInput value={price} onValueChange={setPrice} placeholder="0" suffix="TZS" invalid={!!errors.price} className="tabular" />
        </Field>
        <Field label={t('workshop.job')} required error={errors.note} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={t('sales.jobNotePh')} />
        </Field>
        <Field label={t('workshop.payment')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {t(`payment.${m}`)}
              </option>
            ))}
          </Select>
        </Field>
        {method !== 'cash' && (
          <Field label={t('workshop.reference')}>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
          </Field>
        )}
      </div>
    </Modal>
  )
}
