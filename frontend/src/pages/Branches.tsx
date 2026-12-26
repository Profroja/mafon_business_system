import { titleCase, useBrand } from '@/lib/brand'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Eye, Pencil, Plus, Store } from 'lucide-react'
import { Store as HdrStore } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, CardHeader } from '@/components/ui/primitives'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { fieldErrors, toastError } from '@/lib/errors'
import { Modal } from '@/components/ui/overlays'
import { StoreTypeTag } from '@/components/domain'
import { useData, branchMin } from '@/store/data'
import { useCurrentUser } from '@/store/session'
import { completed, inRange, pct, periodRange, previousRange, sumSales } from '@/lib/analytics'
import type { Branch } from '@/data/types'
import { tzs } from '@/lib/utils'

export function useBranchStats() {
  const branches = useData((s) => s.branches)
  const sales = useData((s) => s.sales)
  const stock = useData((s) => s.stock)
  const products = useData((s) => s.products)
  return useMemo(() => {
    const done = completed(sales)
    const all = sumSales(done.filter((s) => inRange(s.date, periodRange('month'))))
    return new Map(
      branches.map((b) => {
        const bs = done.filter((s) => s.branchId === b.id)
        const month = sumSales(bs.filter((s) => inRange(s.date, periodRange('month'))))
        const prev = sumSales(bs.filter((s) => inRange(s.date, previousRange('month'))))
        const st = stock.filter((s) => s.branchId === b.id)
        const value = st.reduce((a, s) => a + s.qty * (products.find((p) => p.id === s.productId)?.buyPrice ?? 0), 0)
        const productCount = st.filter((s) => s.qty > 0).length
        const low = st.filter(
          (s) =>
            s.qty <=
            branchMin(
              products.find((p) => p.id === s.productId)!,
              b.id,
            ),
        ).length
        return [b.id, { month, delta: pct(month, prev), value, productCount, low, share: all ? (month / all) * 100 : 0 }]
      }),
    )
  }, [branches, sales, stock, products])
}

export default function Branches() {
  const brand = useBrand((s) => s.name)
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()!
  const branches = useData((s) => s.branches)
  const users = useData((s) => s.users)
  const stats = useBranchStats()
  const [editing, setEditing] = useState<Branch | 'new' | null>(null)
  const isAdmin = user.role === 'admin'

  const ordered = [...branches].sort((a, b) => (a.type === 'main' ? -1 : b.type === 'main' ? 1 : 0))

  const columns: Column<Branch>[] = [
    {
      key: 'name',
      header: t('branches.name'),
      render: (b) => (
        <div>
          <p className="font-medium text-slate-900">{b.name}</p>
          <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
            {b.code}
            {b.type === 'main' && <StoreTypeTag type="main" size="sm" />}
          </p>
        </div>
      ),
      sortValue: (b) => b.name,
    },
    { key: 'location', header: t('branches.location'), render: (b) => `${b.location}, ${b.region}`, sortValue: (b) => `${b.region} ${b.location}`, hideBelow: 'md' },
    {
      key: 'manager',
      header: t('branches.manager'),
      render: (b) => users.find((u) => u.id === b.managerId)?.name ?? <span className="text-slate-400">{t('branches.noManager')}</span>,
      sortValue: (b) => users.find((u) => u.id === b.managerId)?.name ?? '',
      hideBelow: 'lg',
    },
    { key: 'phone', header: t('common.phone'), render: (b) => b.phone || <span className="text-slate-300">—</span>, hideBelow: '2xl' },
    {
      key: 'month',
      header: t('branches.monthSales'),
      align: 'right',
      render: (b) => <span className="font-medium text-slate-900">{tzs(stats.get(b.id)?.month ?? 0)}</span>,
      sortValue: (b) => stats.get(b.id)?.month ?? 0,
      hideBelow: 'sm',
    },
    { key: 'status', header: t('branches.status'), render: (b) => <Badge tone={b.status === 'active' ? 'green' : 'neutral'}>{t(`branches.${b.status}`)}</Badge>, sortValue: (b) => b.status },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (b) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {isAdmin && (
            <button
              title={t('common.edit')}
              aria-label={t('common.edit')}
              onClick={() => setEditing(b)}
              className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800"
            >
              <Pencil className="size-4" />
            </button>
          )}
          <button
            title={t('branches.view')}
            aria-label={t('branches.view')}
            onClick={() => navigate(`/branches/${b.id}`)}
            className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800"
          >
            <Eye className="size-4" />
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('branches.title')}
        subtitle={t('branches.subtitle', { company: titleCase(brand) })}
        actions={
          isAdmin && (
            <Button icon={Plus} onClick={() => setEditing('new')}>
              {t('branches.new')}
            </Button>
          )
        }
      />

      {!branches.length && (
        <div className="card">
          <EmptyState
            icon={Store}
            title={t('empty.noBranchesTitle')}
            text={isAdmin ? t('branches.firstHint') : t('empty.noBranchesStaff')}
            action={
              isAdmin ? (
                <Button icon={Plus} onClick={() => setEditing('new')}>
                  {t('branches.new')}
                </Button>
              ) : undefined
            }
          />
        </div>
      )}

      {branches.length > 0 && (
        <Card>
          <CardHeader tone="navy" icon={HdrStore} title={t('nav.branches')} subtitle={t('reports.rowCount', { count: ordered.length })} />
          <DataTable rows={ordered} columns={columns} rowKey={(b) => b.id} onRowClick={(b) => navigate(`/branches/${b.id}`)} pageSize={15} serial />
        </Card>
      )}

      {editing && isAdmin && <BranchModal branch={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function BranchModal({ branch, onClose }: { branch: Branch | null; onClose: () => void }) {
  const { t } = useTranslation()
  const users = useData((s) => s.users)
  const branches = useData((s) => s.branches)
  const addBranch = useData((s) => s.addBranch)
  const updateBranch = useData((s) => s.updateBranch)
  const [f, setF] = useState({
    name: branch?.name ?? '',
    code: branch?.code ?? '',
    location: branch?.location ?? '',
    region: branch?.region ?? '',
    phone: branch?.phone ?? '',
    managerId: branch?.managerId ?? '',
    type: branch?.type ?? ((branches.length ? 'branch' : 'main') as Branch['type']),
    status: branch?.status ?? ('active' as Branch['status']),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const managers = users.filter((u) => u.role === 'branch_manager')

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = t('validation.required')
    if (!f.code.trim()) e.code = t('validation.required')
    if (!f.location.trim()) e.location = t('validation.required')
    if (!f.region.trim()) e.region = t('validation.required')
    setErrors(e)
    if (Object.keys(e).length) return
    const data = { ...f, name: f.name.trim(), code: f.code.trim().toUpperCase(), managerId: f.managerId || null }
    // The server keeps only one main store: saving a new one demotes the old one
    setBusy(true)
    try {
      if (branch) await updateBranch(branch.id, data)
      else await addBranch({ ...data, openedAt: new Date().toISOString().slice(0, 10) })
      toast.success(t('branches.saved', { name: data.name }))
      onClose()
    } catch (err) {
      setErrors(fieldErrors(err))
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={branch ? t('branches.edit') : t('branches.new')}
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
        <Field label={t('branches.name')} required error={errors.name}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t('branches.namePh')} invalid={!!errors.name} />
        </Field>
        <Field label={t('branches.code')} required error={errors.code}>
          <Input value={f.code} maxLength={4} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="SGD" invalid={!!errors.code} className="font-mono" />
        </Field>
        <Field label={t('branches.location')} required error={errors.location}>
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} invalid={!!errors.location} />
        </Field>
        <Field label={t('branches.region')} required error={errors.region}>
          <Input value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} invalid={!!errors.region} />
        </Field>
        <Field label={t('common.phone')}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+255 7XX XXX XXX" />
        </Field>
        <Field label={t('branches.manager')}>
          <Select value={f.managerId} onChange={(e) => setF({ ...f, managerId: e.target.value })}>
            <option value="">{t('branches.noManager')}</option>
            {managers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('branches.type')}>
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Branch['type'] })}>
            <option value="branch">{t('branches.typeBranch')}</option>
            <option value="main">{t('branches.mainStore')}</option>
          </Select>
        </Field>
        <Field label={t('branches.status')}>
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Branch['status'] })}>
            <option value="active">{t('branches.active')}</option>
            <option value="inactive">{t('branches.inactive')}</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
