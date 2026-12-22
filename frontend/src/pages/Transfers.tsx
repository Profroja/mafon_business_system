import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PackageCheck, Plus, Trash2, Truck, X } from 'lucide-react'
import { ArrowLeftRight as HdrArrowLeftRight } from 'lucide-react'
import { toast } from '@/lib/alert'
import { fieldErrors, toastError } from '@/lib/errors'
import { AmountInput, Button, Card, Field, PageHeader, Select, Textarea, CardHeader } from '@/components/ui/primitives'
import { DataTable, TwoLine, type Column } from '@/components/ui/DataTable'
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

  // compact: in the table the button shows only its icon (with a tooltip) unless the screen is very wide
  const actionButton = (x: Transfer, size: 'sm' | 'md' = 'sm', compact = false) => {
    const a = nextAction(x, user)
    if (!a) return null
    const m = meta[a]
    return (
      <Button size={size} variant={a === 'received' ? 'success' : 'primary'} icon={m.icon} onClick={() => setPending({ tr: x, action: a })} title={t(m.label)} aria-label={t(m.label)}>
        {compact ? <span className="hidden min-[2200px]:inline">{t(m.label)}</span> : t(m.label)}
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
      key: 'date',
      header: t('common.date'),
      render: (x) => <span className="text-slate-700">{fmtDate(x.date, { day: '2-digit', month: '2-digit', year: '2-digit' })}</span>,
      sortValue: (x) => x.date,
    },
    {
      key: 'code',
      header: t('transfers.code'),
      render: (x) => <span className="font-medium text-slate-900">{x.code}</span>,
      sortValue: (x) => x.code,
    },
    {
      key: 'from',
      header: t('dashboard.colFrom'),
      className: 'min-w-24 whitespace-normal',
      render: (x) => <span className="text-slate-700">{L.branch(x.fromBranchId)?.name}</span>,
      sortValue: (x) => L.branch(x.fromBranchId)?.name ?? '',
    },
    {
      key: 'to',
      header: t('dashboard.colTo'),
      className: 'min-w-24 whitespace-normal',
      render: (x) => <span className={cn('text-slate-700', x.toBranchId === (scope ?? mine) && 'font-semibold text-slate-900')}>{L.branch(x.toBranchId)?.name}</span>,
      sortValue: (x) => L.branch(x.toBranchId)?.name ?? '',
    },
    {
      key: 'items',
      header: t('stockIn.product'),
      className: 'min-w-28 whitespace-normal',
      render: (x) => (
        <span className="text-slate-700">
          {L.product(x.items[0].productId)?.name}
          {x.items.length > 1 && <span className="ml-1 text-xs text-slate-400">+{x.items.length - 1}</span>}
        </span>
      ),
      sortValue: (x) => L.product(x.items[0].productId)?.name ?? '',
    },
    {
      key: 'qty',
      header: t('closing.qty'),
      align: 'right',
      render: (x) => <span className="tabular font-medium text-slate-900">{num(x.items.reduce((a, i) => a + i.qty, 0))}</span>,
      sortValue: (x) => x.items.reduce((a, i) => a + i.qty, 0),
    },
    // Prices: each (one item per transfer) and the whole quantity, at buying and at selling price
    {
      key: 'buyEach',
      header: <TwoLine text={t('transfers.buyEach')} />,
      align: 'right',
      render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(L.product(x.items[0].productId)?.buyPrice ?? 0) : '—'}</span>,
      hideBelow: 'lg',
    },
    {
      key: 'sellEach',
      header: <TwoLine text={t('transfers.sellEach')} />,
      align: 'right',
      render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(L.product(x.items[0].productId)?.sellPrice ?? 0) : '—'}</span>,
      hideBelow: 'lg',
    },
    {
      key: 'buyTotal',
      header: <TwoLine text={t('transfers.buyTotal')} />,
      align: 'right',
      render: (x) => <span className="tabular font-medium text-slate-900">{num(totals(x).buy)}</span>,
      sortValue: (x) => totals(x).buy,
      hideBelow: '2xl',
    },
    {
      key: 'sellTotal',
      header: <TwoLine text={t('transfers.sellTotal')} />,
      align: 'right',
      render: (x) => <span className="tabular font-medium text-slate-900">{num(totals(x).sell)}</span>,
      sortValue: (x) => totals(x).sell,
      hideBelow: 'lg',
    },
    { key: 'status', header: t('common.status'), render: (x) => <TransferBadge status={x.status} className="whitespace-normal" />, sortValue: (x) => x.status, className: 'max-w-32' },
    {
      key: 'act',
      header: <span className="sr-only">{t('common.actions')}</span>,
      align: 'right',
      render: (x) => (
        <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {actionButton(x, 'sm', true)}
        </div>
      ),
    },
  ]

  const selected = all.find((x) => x.id === selectedId) ?? null

  if (branches.length < 2) return <NoBranchesYet title={t('empty.needTwoBranchesTitle')} text={t('empty.needTwoBranches')} />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('transfers.title')}
        subtitle={t('transfers.subtitle')}
        actions={
          canWrite(user, 'transfers') && (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              {t('transfers.new')}
            </Button>
          )
        }
      />

      <Card className="min-w-0">
        <CardHeader tone="navy" icon={HdrArrowLeftRight} title={t('nav.transfers')} subtitle={t('reports.rowCount', { count: rows.length })} />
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
        <DataTable serial compact rows={rows} columns={columns} rowKey={(x) => x.id} onRowClick={(x) => setSelectedId(x.id)} pageSize={15} />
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
                <span className="text-right text-xs text-slate-500">
                  {fmtDateTime(h.at)} · {L.user(h.by)?.name}
                </span>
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
  const transfers = useData((s) => s.transfers)
  const addTransfer = useData((s) => s.addTransfer)
  const isGM = user.role === 'admin'

  const main = branches.find((b) => b.type === 'main')
  const home = scope ?? user.branchId
  const [from, setFrom] = useState(isGM ? (main?.id ?? branches[0]?.id ?? '') : (home ?? ''))
  const [to, setTo] = useState(branches.find((b) => b.id !== from)?.id ?? '')
  const [productId, setProductId] = useState('')
  const [qty, setQty] = useState('')
  // products already added to this transfer
  const [lines, setLines] = useState<{ productId: string; qty: number }[]>([])
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const onHand = (id: string) => stock.find((s) => s.productId === id && s.branchId === from)?.qty ?? 0
  // stock already asked for in transfers from this branch that are still waiting for approval
  const reserved = (id: string) =>
    transfers
      .filter((x) => x.fromBranchId === from && (x.status === 'pending' || x.status === 'approved'))
      .reduce((a, x) => a + x.items.filter((i) => i.productId === id).reduce((b, i) => b + i.qty, 0), 0)
  const stockAt = (id: string) => Math.max(0, onHand(id) - reserved(id))
  const inList = (id: string) => lines.find((l) => l.productId === id)?.qty ?? 0
  const offered = products.filter((p) => stockAt(p.id) - inList(p.id) > 0)
  const available = productId ? stockAt(productId) - inList(productId) : 0
  const held = productId ? reserved(productId) : 0
  const product = products.find((p) => p.id === productId)

  /** check the picked product and quantity; returns the line, or sets the errors */
  const picked = () => {
    const e: Record<string, string> = {}
    if (!productId) e.product = t('validation.required')
    const n = Number(qty)
    if (!(n > 0)) e.qty = t('validation.positive')
    else if (n > available) e.qty = t('validation.exceedsStock', { n: available })
    setErrors(e)
    return Object.keys(e).length ? null : { productId, qty: n }
  }
  const addLine = () => {
    const l = picked()
    if (!l) return
    setLines((ls) => (ls.some((x) => x.productId === l.productId) ? ls.map((x) => (x.productId === l.productId ? { ...x, qty: x.qty + l.qty } : x)) : [...ls, l]))
    setProductId('')
    setQty('')
  }

  const save = async () => {
    // a product picked but not yet added to the list goes too
    let items = lines
    if (productId || qty) {
      const l = picked()
      if (!l) return
      items = [...lines.filter((x) => x.productId !== l.productId), { productId: l.productId, qty: l.qty + inList(l.productId) }]
    }
    const e: Record<string, string> = {}
    if (from === to) e.to = t('validation.sameBranch')
    if (!items.length) e.product = t('transfers.addOne')
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const tr = await addTransfer({ fromBranchId: from, toBranchId: to, items, note: note.trim() })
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
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon={Truck} loading={saving} onClick={save}>
            {t(isGM ? 'transfers.sendNow' : 'transfers.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('transfers.from')} required>
            <Select
              value={from}
              disabled={!isGM && !!home}
              onChange={(e) => {
                const v = e.target.value
                setFrom(v)
                setProductId('')
                setLines([])
                if (to === v) setTo(branches.find((b) => b.id !== v)?.id ?? '')
              }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('transfers.to')} required error={errors.to}>
            <Select value={to} onChange={(e) => setTo(e.target.value)} invalid={!!errors.to}>
              {branches
                .filter((b) => b.id !== from)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <Field
          label={t('transfers.product')}
          required
          error={errors.product}
          hint={
            product
              ? `${t('transfers.available')}: ${num(available)} ${loc(L.unit(product.unitId)?.name).toLowerCase()}` + (held > 0 ? ` · ${t('transfers.reserved', { n: num(held) })}` : '')
              : undefined
          }
        >
          <SearchSelect
            value={productId}
            onChange={setProductId}
            invalid={!!errors.product}
            placeholder={offered.length ? t('common.typeToSearch') : t('transfers.nothingHere')}
            emptyText={t('transfers.nothingHere')}
            options={offered.map((p) => ({ value: p.id, label: p.name, hint: num(stockAt(p.id)), keywords: p.sku }))}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Field label={t('transfers.qty')} required error={errors.qty} className="flex-1">
            <AmountInput decimals value={qty} onValueChange={setQty} placeholder="0" invalid={!!errors.qty} className="tabular" />
          </Field>
          <Button variant="outline" icon={Plus} onClick={addLine} className={errors.qty ? 'mb-6' : ''}>
            {t('transfers.addToList')}
          </Button>
        </div>
        {lines.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] font-semibold text-slate-700">
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">{t('transfers.product')}</th>
                  <th className="px-3 py-2 text-right">{t('transfers.qty')}</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{L.product(l.productId)?.name}</td>
                    <td className="tabular px-3 py-2 text-right">
                      {num(l.qty)} <span className="text-xs text-slate-400">{loc(L.unit(L.product(l.productId)?.unitId ?? '')?.name).toLowerCase()}</span>
                    </td>
                    <td className="px-2 text-right">
                      <button
                        type="button"
                        className="cursor-pointer text-slate-400 hover:text-red-600"
                        aria-label={t('common.delete')}
                        onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line bg-slate-50 px-3 py-2 text-xs text-slate-500">{t('transfers.inList', { n: lines.length })}</p>
          </div>
        )}
        <Field label={t('transfers.note')}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('transfers.notePh')} className="min-h-[64px]" />
        </Field>
      </div>
    </Modal>
  )
}
