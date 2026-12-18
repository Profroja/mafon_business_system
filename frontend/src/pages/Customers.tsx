import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Banknote, Mail, MapPin, Pencil, Phone, Plus, UserCheck, UserPlus, Users } from 'lucide-react'
import { Contact as HdrContact } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, Field, Input, PageHeader, Select, CardHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { Drawer, Modal } from '@/components/ui/overlays'
import { NoBranchesYet, PaymentLabel, SaleStatusBadge, useLookups } from '@/components/domain'
import { toastError } from '@/lib/errors'
import { useData } from '@/store/data'
import { canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange, periodRange } from '@/lib/analytics'
import type { Customer } from '@/data/types'
import { fmtDate, isoDay, num, timeAgo, tzs, tzsCompact } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
import type { ReportDoc } from '@/lib/report'

interface Stats {
  orders: number
  total: number
  last: string | null
}

export default function Customers() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const [params] = useSearchParams()
  const customers = useData((s) => s.customers)
  const sales = useData((s) => s.sales)
  const branches = useData((s) => s.branches)

  const [q, setQ] = useState(params.get('q') ?? '')
  const [branch, setBranch] = useState('all')
  const [selected, setSelected] = useState<Customer | null>(null)
  const [editing, setEditing] = useState<Customer | 'new' | null>(null)

  const stats = useMemo(() => {
    const m = new Map<string, Stats>()
    for (const s of sales) {
      if (!s.customerId || s.status !== 'completed') continue
      const cur = m.get(s.customerId) ?? { orders: 0, total: 0, last: null }
      cur.orders++
      cur.total += s.total
      if (!cur.last || s.date > cur.last) cur.last = s.date
      m.set(s.customerId, cur)
    }
    return m
  }, [sales])
  const st = (id: string): Stats => stats.get(id) ?? { orders: 0, total: 0, last: null }

  const scoped = customers.filter((c) => !scope || c.branchId === scope)
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return scoped.filter(
      (c) => (branch === 'all' || c.branchId === branch) && (!s || c.name.toLowerCase().includes(s) || c.phone.replace(/\s/g, '').includes(s.replace(/\s/g, '')) || c.email.toLowerCase().includes(s)),
    )
  }, [scoped, q, branch])

  const thirty = new Date()
  thirty.setDate(thirty.getDate() - 30)
  const active = scoped.filter((c) => (st(c.id).last ?? '') >= thirty.toISOString()).length
  const newMonth = scoped.filter((c) => inRange(c.createdAt, periodRange('month'))).length
  const revenue = scoped.reduce((a, c) => a + st(c.id).total, 0)

  const columns: Column<Customer>[] = [
    {
      key: 'name',
      header: t('customers.name'),
      render: (c) => (
        <div>
          <p className="font-medium text-slate-900">{c.name}</p>
          <p className="text-xs text-slate-400 md:hidden">{c.phone}</p>
        </div>
      ),
      sortValue: (c) => c.name,
    },
    { key: 'phone', header: t('common.phone'), render: (c) => c.phone, hideBelow: 'md' },
    { key: 'email', header: t('common.email'), render: (c) => c.email || <span className="text-slate-300">—</span>, hideBelow: '2xl' },
    { key: 'address', header: t('common.address'), render: (c) => <span className="text-slate-600">{c.address || '—'}</span>, hideBelow: 'wide' },
    { key: 'reg', header: t('customers.registered'), render: (c) => fmtDate(c.createdAt), sortValue: (c) => c.createdAt, hideBelow: 'md' },
    { key: 'orders', header: t('customers.orders'), render: (c) => num(st(c.id).orders), sortValue: (c) => st(c.id).orders, align: 'right', hideBelow: 'sm' },
    { key: 'total', header: t('customers.purchases'), render: (c) => <span className="font-semibold text-slate-900">{tzs(st(c.id).total)}</span>, sortValue: (c) => st(c.id).total, align: 'right' },
    {
      key: 'last',
      header: t('customers.lastPurchase'),
      render: (c) => (st(c.id).last ? timeAgo(st(c.id).last!) : <span className="text-slate-300">—</span>),
      sortValue: (c) => st(c.id).last ?? '',
      hideBelow: 'lg',
    },
  ]

  const canEdit = canWrite(user, 'customers')

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('customers.title')}
        subtitle={t('customers.subtitle')}
        actions={
          <>
            <ExportMenu
              build={(): ReportDoc => ({
                file: `mafon-customers-${isoDay(new Date())}`,
                title: t('customers.title'),
                subtitle: fmtDate(new Date()),
                summary: [
                  { label: t('customers.total'), value: rows.length },
                  { label: t('customers.orders'), value: rows.reduce((a, c) => a + st(c.id).orders, 0) },
                  { label: t('customers.purchases'), value: tzs(rows.reduce((a, c) => a + st(c.id).total, 0)) },
                ],
                sections: [
                  {
                    title: t('report.details'),
                    tables: [
                      {
                        headers: [t('customers.name'), t('common.phone'), t('common.email'), t('common.address'), t('customers.registered'), t('customers.orders'), t('customers.purchases')],
                        align: ['l', 'l', 'l', 'l', 'l', 'r', 'r'],
                        rows: rows.map((c) => [c.name, c.phone || '—', c.email || '—', c.address || '—', fmtDate(c.createdAt), st(c.id).orders, st(c.id).total]),
                        foot: [t('common.total'), '', '', '', '', rows.reduce((a, c) => a + st(c.id).orders, 0), rows.reduce((a, c) => a + st(c.id).total, 0)],
                        empty: t('common.noResults'),
                      },
                    ],
                  },
                ],
              })}
            />
            {canEdit && (
              <Button icon={Plus} onClick={() => setEditing('new')}>
                {t('customers.new')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard label={t('customers.total')} value={num(scoped.length)} icon={Users} accent="navy" />
        <KpiCard label={t('customers.active')} value={num(active)} icon={UserCheck} accent="green" foot={t('customers.activeSub')} />
        <KpiCard label={t('customers.newThisMonth')} value={num(newMonth)} icon={UserPlus} accent="sky" />
        <KpiCard label={t('customers.revenue')} value={tzsCompact(revenue)} icon={Banknote} accent="violet" />
      </div>

      <Card>
        <CardHeader tone="green" icon={HdrContact} title={t('nav.customers')} subtitle={t('reports.rowCount', { count: rows.length })} />
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={t('customers.searchPh')} />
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
        <DataTable rows={rows} columns={columns} rowKey={(c) => c.id} onRowClick={setSelected} initialSort={{ key: 'total', dir: 'desc' }} />
      </Card>

      {selected && (
        <Drawer
          open
          onClose={() => setSelected(null)}
          title={selected.name}
          subtitle={`${t('customers.registered')}: ${fmtDate(selected.createdAt)}`}
          footer={
            canEdit && (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(selected)}>
                {t('common.edit')}
              </Button>
            )
          }
        >
          <div className="space-y-2 text-sm text-slate-700">
            <p className="flex items-center gap-2.5">
              <Phone className="size-4 text-slate-400" />
              {selected.phone}
            </p>
            {selected.email && (
              <p className="flex items-center gap-2.5">
                <Mail className="size-4 text-slate-400" />
                {selected.email}
              </p>
            )}
            {selected.address && (
              <p className="flex items-center gap-2.5">
                <MapPin className="size-4 text-slate-400" />
                {selected.address} · {L.branch(selected.branchId)?.name}
              </p>
            )}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500">{t('customers.purchases')}</p>
              <p className="text-base font-semibold text-slate-900">{tzs(st(selected.id).total)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500">{t('customers.orders')}</p>
              <p className="text-base font-semibold text-slate-900">{num(st(selected.id).orders)}</p>
            </div>
          </div>
          <h4 className="mt-6 mb-3 text-sm font-semibold text-slate-900">{t('customers.history')}</h4>
          {(() => {
            const list = sales.filter((s) => s.customerId === selected.id).slice(0, 25)
            if (!list.length) return <p className="rounded-xl border border-dashed border-line py-8 text-center text-sm text-slate-500">{t('customers.noPurchases')}</p>
            return (
              <ul className="divide-y divide-slate-100 rounded-xl border border-line">
                {list.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-slate-800">
                        {s.receiptNo} · <span className="font-normal text-slate-500">{fmtDate(s.date)}</span>
                      </p>
                      <p className="truncate text-xs text-slate-500">{s.items.map((i) => L.product(i.productId)?.name).join(', ')}</p>
                      <div className="mt-1 flex items-center gap-2 text-xs">
                        <PaymentLabel method={s.paymentMethod} />
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="tabular text-sm font-semibold text-slate-900">{tzs(s.total)}</span>
                      <SaleStatusBadge status={s.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )
          })()}
        </Drawer>
      )}

      {editing && (
        <CustomerModal
          customer={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null)
            if (selected) setSelected(c)
          }}
        />
      )}
    </div>
  )
}

function CustomerModal({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: (c: Customer) => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const addCustomer = useData((s) => s.addCustomer)
  const updateCustomer = useData((s) => s.updateCustomer)
  const [f, setF] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    branchId: customer?.branchId ?? scope ?? user.branchId ?? branches[0]?.id ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = t('validation.required')
    if (!/^\+?[\d\s]{9,15}$/.test(f.phone.trim())) e.phone = t('validation.invalidPhone')
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) e.email = t('validation.invalidEmail')
    setErrors(e)
    if (Object.keys(e).length) return
    const data = { name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), address: f.address.trim(), branchId: f.branchId }
    setBusy(true)
    try {
      if (customer) {
        await updateCustomer(customer.id, data)
        toast.success(t('customers.updated', { name: data.name }))
        onSaved({ ...customer, ...data })
      } else {
        const c = await addCustomer(data)
        toast.success(t('customers.saved', { name: data.name }))
        onSaved(c)
      }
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
      title={customer ? t('customers.editTitle') : t('customers.new')}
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('customers.name')} required error={errors.name} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t('customers.namePh')} invalid={!!errors.name} autoFocus />
        </Field>
        <Field label={t('common.phone')} required error={errors.phone}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+255 7XX XXX XXX" invalid={!!errors.phone} icon={Phone} />
        </Field>
        <Field label={t('common.email')} error={errors.email} hint={t('common.optional')}>
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="jina@kampuni.co.tz" invalid={!!errors.email} icon={Mail} />
        </Field>
        <Field label={t('common.address')}>
          <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder={t('customers.addressPh')} icon={MapPin} />
        </Field>
        <Field label={t('customers.homeBranch')}>
          <Select value={f.branchId} disabled={!!scope} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
