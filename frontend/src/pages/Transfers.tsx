import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PackageCheck, Plus, Truck, X } from 'lucide-react'
import { toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui/primitives'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { ConfirmDialog, Drawer, Modal } from '@/components/ui/overlays'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { NoBranchesYet, TransferBadge, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { loc } from '@/i18n'
import type { Transfer, User } from '@/data/types'
import { cn, fmtDate, fmtDateTime, num } from '@/lib/utils'

type Action = 'shipped' | 'received' | 'rejected'

/**
 * Simple flow (same rules as transfer_actions() on the server):
 * the General Manager approves & ships in one step, then the receiving branch marks it received.
 */
function nextAction(t: Transfer, u: User): Action | null {
  if ((t.status === 'pending' || t.status === 'approved') && u.role === 'admin') return 'shipped'
  if (t.status === 'shipped' && (u.role === 'admin' || (u.branchId === t.toBranchId && (u.role === 'branch_manager' || u.role === 'storekeeper')))) return 'received'
  return null
}

const meta = {
  shipped: { label: 'transfers.approveShip', icon: Truck, tone: 'primary', title: 'transfers.shipTitle', text: 'transfers.shipText' },
  received: { label: 'transfers.receive', icon: PackageCheck, tone: 'success', title: 'transfers.receiveTitle', text: 'transfers.receiveText' },
  rejected: { label: 'transfers.reject', icon: X, tone: 'danger', title: 'transfers.rejectTitle', text: 'transfers.rejectText' },
} as const

export default function Transfers() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const branches = useData((s) => s.branches)
  const all = useData((s) => s.transfers)
  const setStatus = useData((s) => s.setTransferStatus)

  const [q, setQ] = useState('')
  const [view, setView] = useState('all')
  const [creating, setCreating] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ tr: Transfer; action: Action } | null>(null)

  const mine = user.branchId
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all
      .filter(
        (x) =>
          (!scope || x.fromBranchId === scope || x.toBranchId === scope) &&
          (view === 'all' ||
            (view === 'action' && !!nextAction(x, user)) ||
            (view === 'incoming' && x.toBranchId === (scope ?? mine)) ||
            (view === 'outgoing' && x.fromBranchId === (scope ?? mine)) ||
            x.status === view) &&
          (!s || x.code.toLowerCase().includes(s) || x.items.some((i) => L.product(i.productId)?.name.toLowerCase().includes(s))),
      )
      .sort((a, b) => Number(!!nextAction(b, user)) - Number(!!nextAction(a, user)))
  }, [all, scope, view, q, user, mine]) // eslint-disable-line react-hooks/exhaustive-deps

  const actionButton = (x: Transfer, size: 'sm' | 'md' = 'sm') => {
    const a = nextAction(x, user)
    if (!a) return null
    const m = meta[a]
    return (
      <Button size={size} variant={a === 'received' ? 'success' : 'primary'} icon={m.icon} onClick={() => setPending({ tr: x, action: a })}>
        {t(m.label)}
      </Button>
    )
  }

  const totals = (x: Transfer) =>
    x.items.reduce(
      (a, i) => {
        const p = L.product(i.productId)
        return { buy: a.buy + i.qty * (p?.buyPrice ?? 0), sell: a.sell + i.qty * (p?.sellPrice ?? 0) }
      },
      { buy: 0, sell: 0 },
    )

  const columns: Column<Transfer>[] = [
    {
      key: 'code',
      header: t('transfers.code'),
      render: (x) => (
        <div>
          <p className="font-medium text-slate-900">{x.code}</p>
          <p className="text-xs text-slate-400">{fmtDate(x.date)}</p>
        </div>
      ),
      sortValue: (x) => x.date,
    },
    {
      key: 'route',
      header: t('transfers.route'),
      render: (x) => (
        <span className="inline-flex items-center gap-1.5 text-slate-700">
          {L.branch(x.fromBranchId)?.name}
          <ArrowRight className="size-3.5 text-slate-400" />
          <span className={cn(x.toBranchId === (scope ?? mine) && 'font-semibold text-slate-900')}>{L.branch(x.toBranchId)?.name}</span>
        </span>
      ),
    },
    {
      key: 'items',
      header: t('stockIn.product'),
      render: (x) => (
        <span className="block max-w-56 truncate text-slate-600">
          {num(x.items[0].qty)} × {L.product(x.items[0].productId)?.name}
          {x.items.length > 1 && <span className="ml-1 text-xs text-slate-400">+{x.items.length - 1}</span>}
        </span>
      ),
      hideBelow: 'md',
    },
    // Prices: each (one item per transfer) and the whole quantity, at buying and at selling price
    {
      key: 'buyEach',
      header: t('transfers.buyEach'),
      align: 'right',
      render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(L.product(x.items[0].productId)?.buyPrice ?? 0) : '—'}</span>,
      hideBelow: 'xl',
    },
    {
      key: 'sellEach',
      header: t('transfers.sellEach'),
      align: 'right',
      render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(L.product(x.items[0].productId)?.sellPrice ?? 0) : '—'}</span>,
      hideBelow: 'xl',
    },
    {
      key: 'buyTotal',
      header: t('transfers.buyTotal'),
      align: 'right',
      render: (x) => <span className="tabular font-medium text-slate-900">{num(totals(x).buy)}</span>,
      sortValue: (x) => totals(x).buy,
      hideBelow: 'lg',
    },
    {
      key: 'sellTotal',
      header: t('transfers.sellTotal'),
      align: 'right',
      render: (x) => <span className="tabular font-medium text-slate-900">{num(totals(x).sell)}</span>,
      sortValue: (x) => totals(x).sell,
      hideBelow: 'lg',
    },
    { key: 'status', header: t('common.status'), render: (x) => <TransferBadge status={x.status} />, sortValue: (x) => x.status },
    {
      key: 'act',
      header: t('common.actions'),
      align: 'right',
      render: (x) => <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actionButton(x)}</div>,
    },
  ]

  const selected = all.find((x) => x.id === selectedId) ?? null

  if (branches.length < 2) return <NoBranchesYet title={t('empty.needTwoBranchesTitle')} text={t('empty.needTwoBranches')} />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('transfers.title')}
        subtitle={t('transfers.subtitle')}
        actions={canWrite(user, 'transfers') && <Button icon={Plus} onClick={() => setCreating(true)}>{t('transfers.new')}</Button>}
      />

      <Card className="min-w-0">
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={`${t('transfers.code')}, ${t('stockIn.product').toLowerCase()}…`} className="sm:w-60" />
          <FilterSelect value={view} onChange={setView}>
            <option value="all">{t('transfers.viewAll')}</option>
            <option value="action">{t('transfers.viewAction')}</option>
            {(scope ?? mine) && <option value="incoming">{t('transfers.viewIncoming')}</option>}
            {(scope ?? mine) && <option value="outgoing">{t('transfers.viewOutgoing')}</option>}
            <option value="pending">{t('transferStatus.pending')}</option>
            <option value="shipped">{t('transferStatus.shipped')}</option>
            <option value="received">{t('transferStatus.received')}</option>
            <option value="rejected">{t('transferStatus.rejected')}</option>
          </FilterSelect>
        </Toolbar>
        <DataTable serial rows={rows} columns={columns} rowKey={(x) => x.id} onRowClick={(x) => setSelectedId(x.id)} pageSize={15} />
      </Card>

      {creating && <NewTransferModal onClose={() => setCreating(false)} />}

      {pending && (
        <ConfirmDialog
          open
          onClose={() => setPending(null)}
          tone={meta[pending.action].tone}
          title={t(meta[pending.action].title, { code: pending.tr.code })}
          message={`${pending.tr.items.map((i) => `${num(i.qty)} × ${L.product(i.productId)?.name}`).join(', ')} · ${L.branch(pending.tr.fromBranchId)?.name} → ${L.branch(pending.tr.toBranchId)?.name}. ${t(meta[pending.action].text)}`}
          confirmLabel={t(meta[pending.action].label)}
          onConfirm={async () => {
            await setStatus(pending.tr.id, pending.action)
            setSelectedId(null)
            toast.success(t('transfers.updated', { code: pending.tr.code, status: t(`transferStatus.${pending.action}`) }))
          }}
        />
      )}

      {selected && (
        <Drawer
          open
          onClose={() => setSelectedId(null)}
          title={t('transfers.details')}
          subtitle={`${selected.code} · ${fmtDate(selected.date)}`}
          footer={
            nextAction(selected, user) && (
              <>
                {user.role === 'admin' && selected.status !== 'shipped' && (
                  <Button variant="secondary" icon={X} onClick={() => setPending({ tr: selected, action: 'rejected' })}>
                    {t('transfers.reject')}
                  </Button>
                )}
                {actionButton(selected, 'md')}
              </>
            )
          }
        >
          <div className="flex items-center justify-between rounded-xl border border-line p-4">
            <div>
              <p className="text-xs text-slate-500">{t('transfers.from')}</p>
              <p className="text-sm font-semibold text-slate-900">{L.branch(selected.fromBranchId)?.name}</p>
            </div>
            <ArrowRight className="size-5 text-slate-300" />
            <div className="text-right">
              <p className="text-xs text-slate-500">{t('transfers.to')}</p>
              <p className="text-sm font-semibold text-slate-900">{L.branch(selected.toBranchId)?.name}</p>
            </div>
          </div>

          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-line">
            {selected.items.map((i) => {
              const p = L.product(i.productId)
              return (
                <li key={i.productId} className="flex items-center justify-between gap-3 px-4 py-3">
                  <p className="text-[13px] font-medium text-slate-800">{p?.name}</p>
                  <span className="tabular text-sm font-semibold">
                    {num(i.qty)} <span className="text-xs font-normal text-slate-500">{loc(L.unit(p?.unitId ?? '')?.name).toLowerCase()}</span>
                  </span>
                </li>
              )
            })}
          </ul>
          {selected.note && <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-600">{selected.note}</p>}

          <ul className="mt-5 space-y-2 text-[13px]">
            {selected.history.map((h) => (
              <li key={h.status + h.at} className="flex items-center justify-between gap-3">
                <TransferBadge status={h.status} />
                <span className="text-right text-xs text-slate-500">{fmtDateTime(h.at)} · {L.user(h.by)?.name}</span>
              </li>
            ))}
          </ul>
        </Drawer>
      )}
    </div>
  )
}

function NewTransferModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const branches = useData((s) => s.branches)
  const products = useData((s) => s.products)
  const stock = useData((s) => s.stock)
  const addTransfer = useData((s) => s.addTransfer)
  const isGM = user.role === 'admin'

  const main = branches.find((b) => b.type === 'main')
  const home = scope ?? user.branchId
  const [from, setFrom] = useState(isGM ? (main?.id ?? branches[0]?.id ?? '') : (home ?? ''))
  const [to, setTo] = useState(branches.find((b) => b.id !== from)?.id ?? '')
  const [productId, setProductId] = useState('')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const stockAt = (id: string) => stock.find((s) => s.productId === id && s.branchId === from)?.qty ?? 0
  const offered = products.filter((p) => stockAt(p.id) > 0)
  const available = productId ? stockAt(productId) : 0
  const product = products.find((p) => p.id === productId)

  const save = async () => {
    const e: Record<string, string> = {}
    if (from === to) e.to = t('validation.sameBranch')
    if (!productId) e.product = t('validation.required')
    const n = Number(qty)
    if (!(n > 0)) e.qty = t('validation.positive')
    else if (n > available) e.qty = t('validation.exceedsStock', { n: available })
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const tr = await addTransfer({ fromBranchId: from, toBranchId: to, items: [{ productId, qty: n }], note: note.trim() })
      toast.success(t(tr.status === 'shipped' ? 'transfers.sent' : 'transfers.submitted', { code: tr.code }))
      onClose()
    } catch (err) {
      setErrors(fieldErrors(err))
      toastError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('transfers.new')}
      subtitle={t(isGM ? 'transfers.newSubGM' : 'transfers.newSub')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button icon={Truck} loading={saving} onClick={save}>{t(isGM ? 'transfers.sendNow' : 'transfers.submit')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('transfers.from')} required>
            <Select value={from} disabled={!isGM && !!home} onChange={(e) => { const v = e.target.value; setFrom(v); setProductId(''); if (to === v) setTo(branches.find((b) => b.id !== v)?.id ?? '') }}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label={t('transfers.to')} required error={errors.to}>
            <Select value={to} onChange={(e) => setTo(e.target.value)} invalid={!!errors.to}>
              {branches.filter((b) => b.id !== from).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label={t('transfers.product')} required error={errors.product} hint={product ? `${t('transfers.available')}: ${num(available)} ${loc(L.unit(product.unitId)?.name).toLowerCase()}` : undefined}>
          <SearchSelect
            value={productId}
            onChange={setProductId}
            invalid={!!errors.product}
            placeholder={offered.length ? t('common.typeToSearch') : t('transfers.nothingHere')}
            emptyText={t('transfers.nothingHere')}
            options={offered.map((p) => ({ value: p.id, label: p.name, hint: num(stockAt(p.id)), keywords: p.sku }))}
          />
        </Field>
        <Field label={t('transfers.qty')} required error={errors.qty}>
          <Input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" invalid={!!errors.qty} className="tabular" />
        </Field>
        <Field label={t('transfers.note')}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('transfers.notePh')} className="min-h-[64px]" />
        </Field>
      </div>
    </Modal>
  )
}
