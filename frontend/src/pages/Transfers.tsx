import { ReasonDialog } from '@/components/EditLog'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, BadgeCheck, PackageCheck, PackageOpen, Printer, Plus, Trash2, TriangleAlert, Truck, X } from 'lucide-react'
import { ArrowLeftRight as HdrArrowLeftRight } from 'lucide-react'
import { confirmAlert, toast } from '@/lib/alert'
import { errorMessage, fieldErrors, toastError } from '@/lib/errors'
import { AmountInput, Button, Card, Field, Input, PageHeader, Select, Textarea, CardHeader } from '@/components/ui/primitives'
import { DataTable, TwoLine, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { Drawer, Modal } from '@/components/ui/overlays'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { NoBranchesYet, TransferBadge, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch, granted } from '@/store/session'
import { loc } from '@/i18n'
import type { Transfer, User } from '@/data/types'
import { SignaturePad } from '@/components/SignaturePad'
import { downloadPdf, type ReportDoc } from '@/lib/report'
import { cn, fmtDate, fmtDateTime, num, priceAt } from '@/lib/utils'

type Action = 'approved' | 'shipped' | 'received' | 'rejected'

/**
 * Simple flow (same rules as transfer_actions() on the server):
 * the General Manager approves & ships in one step, then the receiving branch marks it received.
 */
/** same rule as can_delete_transfer() on the server */
function canDelete(t: Transfer, u: User) {
  if (t.status !== 'pending') return false
  if (u.role === 'admin' || t.requestedBy === u.id) return true
  return (u.role === 'storekeeper' || u.role === 'branch_manager' || granted(u, 'transfers')) && u.branchId === t.fromBranchId
}

const signedTransfers = () => useData.getState().settings.transferSignatures

function nextAction(t: Transfer, u: User): Action | null {
  if (signedTransfers()) {
    // signed flow: the manager approves (signs), the sending store releases the goods (signs), the branch receives (signs)
    if (t.status === 'pending' && u.role === 'admin') return 'approved'
    if (t.status === 'approved' && (u.role === 'admin' || (u.branchId === t.fromBranchId && (u.role === 'branch_manager' || u.role === 'storekeeper' || granted(u, 'transfers'))))) return 'shipped'
  } else if ((t.status === 'pending' || t.status === 'approved') && u.role === 'admin') return 'shipped'
  if (t.status === 'shipped' && (u.role === 'admin' || (u.branchId === t.toBranchId && (u.role === 'branch_manager' || u.role === 'storekeeper' || granted(u, 'transfers'))))) return 'received'
  return null
}

const meta = {
  approved: { label: 'transfers.approve', icon: BadgeCheck, tone: 'primary', title: 'transfers.approveTitle', text: 'transfers.approveText' },
  release: { label: 'transfers.release', icon: PackageOpen, tone: 'primary', title: 'transfers.releaseTitle', text: 'transfers.releaseText' },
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
  const deleteTransfer = useData((s) => s.deleteTransfer)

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
    const m = meta[a === 'shipped' && x.status === 'approved' ? 'release' : a]
    return (
      <Button size={size} variant={a === 'received' ? 'success' : 'primary'} icon={m.icon} onClick={() => setPending({ tr: x, action: a })} title={t(m.label)} aria-label={t(m.label)}>
        {compact ? <span className="hidden min-[2200px]:inline">{t(m.label)}</span> : t(m.label)}
      </Button>
    )
  }

  // printable transfer document: goods, quantities and every signature
  const transferDoc = (x: Transfer): ReportDoc => {
    const by = (st: string) => x.history.filter((h) => h.status === st).at(-1)
    return {
      file: `transfer-${x.code}`,
      title: t('transfers.docTitle', { code: x.code }),
      subtitle: `${L.branch(x.fromBranchId)?.name} → ${L.branch(x.toBranchId)?.name}`,
      meta: [
        { label: t('transfers.from'), value: L.branch(x.fromBranchId)?.name ?? '' },
        { label: t('transfers.to'), value: L.branch(x.toBranchId)?.name ?? '' },
        { label: t('common.date'), value: fmtDateTime(x.date) },
        { label: t('common.status'), value: t(`transferStatus.${x.status}`) },
        { label: t('transfers.requestedBy'), value: L.user(x.requestedBy)?.name ?? '' },
        ...(x.note ? [{ label: t('common.note'), value: x.note }] : []),
      ],
      sections: [
        {
          tables: [
            {
              headers: [t('stockIn.product'), t('transfers.sentQty'), t('transfers.receivedQty')],
              align: ['l', 'r', 'r'],
              rows: x.items.map((i) => [
                L.product(i.productId)?.name ?? '',
                num(i.qty),
                i.receivedQty == null ? '—' : i.receivedQty < i.qty ? { v: num(i.receivedQty), tone: 'red' as const } : num(i.receivedQty),
              ]),
            },
          ],
        },
      ],
      signaturesTitle: t('sign.signatures'),
      signatures: (['approved', 'shipped', 'received'] as const)
        .map((st) => ({ st, h: by(st) }))
        .filter((r) => r.h)
        .map(({ st, h }) => ({
          role: t(`transfers.signedAs.${st}`),
          name: L.user(h!.by)?.name ?? '',
          at: fmtDateTime(h!.at),
          extra: [h!.carrier ? `${t('transfers.carrier')}: ${h!.carrier}` : '', st === 'received' && x.receiveNote ? x.receiveNote : ''].filter(Boolean).join(' · '),
          image: h!.signature,
        })),
    }
  }

  const showCost = abilities.seeCosts(user.role)
  const showSell = abilities.seeSellPrices(user.role)
  const totals = (x: Transfer) =>
    x.items.reduce(
      (a, i) => {
        const p = L.product(i.productId)
        return { buy: a.buy + i.qty * (p?.buyPrice ?? 0), sell: a.sell + i.qty * (p ? priceAt(p, x.toBranchId) : 0) }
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
    {
      key: 'received',
      header: t('transfers.receivedCol'),
      align: 'right',
      // filled in once the receiving branch confirms; amber when less arrived than was sent
      render: (x) => {
        if (x.status !== 'received') return <span className="text-slate-400">—</span>
        const got = x.items.reduce((a, i) => a + (i.receivedQty ?? i.qty), 0)
        return <span className={cn('tabular font-medium', x.short ? 'text-amber-700' : 'text-emerald-700')}>{num(got)}</span>
      },
      sortValue: (x) => (x.status === 'received' ? x.items.reduce((a, i) => a + (i.receivedQty ?? i.qty), 0) : -1),
    },
    // Prices: each (one item per transfer) and the whole quantity, at buying and at selling price
    ...(showCost
      ? ([
          {
            key: 'buyEach',
            header: <TwoLine text={t('transfers.buyEach')} />,
            align: 'right',
            render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(L.product(x.items[0].productId)?.buyPrice ?? 0) : '—'}</span>,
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
        ] as Column<Transfer>[])
      : []),
    ...(showSell
      ? ([
          {
            key: 'sellEach',
            header: <TwoLine text={t('transfers.sellEach')} />,
            align: 'right',
            render: (x) => <span className="tabular text-slate-600">{x.items.length === 1 ? num(priceAt(L.product(x.items[0].productId) ?? { sellPrice: 0 }, x.toBranchId)) : '—'}</span>,
            hideBelow: 'lg',
          },
          {
            key: 'sellTotal',
            header: <TwoLine text={t('transfers.sellTotal')} />,
            align: 'right',
            render: (x) => <span className="tabular font-medium text-slate-900">{num(totals(x).sell)}</span>,
            sortValue: (x) => totals(x).sell,
            hideBelow: 'lg',
          },
        ] as Column<Transfer>[])
      : []),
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

      {pending && pending.action !== 'rejected' && (
        <TransferActionModal
          tr={pending.tr}
          action={pending.action}
          onClose={() => setPending(null)}
          onDone={() => {
            setSelectedId(null)
            setPending(null)
          }}
        />
      )}
      {pending && pending.action === 'rejected' && (
        <ReasonDialog
          title={t(meta[pending.action].title, { code: pending.tr.code })}
          message={`${pending.tr.items.map((i) => `${num(i.qty)} × ${L.product(i.productId)?.name}`).join(', ')} · ${L.branch(pending.tr.fromBranchId)?.name} → ${L.branch(pending.tr.toBranchId)?.name}. ${t(meta[pending.action].text)}`}
          confirmLabel={t(meta[pending.action].label)}
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            await useData.getState().setTransferStatus(pending.tr.id, 'rejected', { note: reason })
            setSelectedId(null)
            toast.success(t('transfers.updated', { code: pending.tr.code, status: t('transferStatus.rejected') }))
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
            <>
              <Button variant="secondary" icon={Printer} onClick={() => downloadPdf(transferDoc(selected))}>
                {t('transfers.print')}
              </Button>
              {(nextAction(selected, user) || canDelete(selected, user)) && (
                <>
                  {canDelete(selected, user) && (
                    <Button
                      variant="secondary"
                      icon={Trash2}
                      onClick={() =>
                        confirmAlert({
                          title: t('transfers.deleteTitle', { code: selected.code }),
                          text: t('transfers.deleteText'),
                          confirmLabel: t('common.delete'),
                          tone: 'danger',
                          action: () => deleteTransfer(selected.id),
                          describeError: errorMessage,
                        }).then((ok) => {
                          if (!ok) return
                          setSelectedId(null)
                          toast.success(t('transfers.deleted', { code: selected.code }))
                        })
                      }
                    >
                      {t('common.delete')}
                    </Button>
                  )}
                  {user.role === 'admin' && (selected.status === 'pending' || selected.status === 'approved') && (
                    <Button variant="secondary" icon={X} onClick={() => setPending({ tr: selected, action: 'rejected' })}>
                      {t('transfers.reject')}
                    </Button>
                  )}
                  {nextAction(selected, user) && actionButton(selected, 'md')}
                </>
              )}
            </>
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

          {selected.short && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-semibold">{t('transfers.shortTitle')}</p>
                {selected.receiveNote && <p className="mt-0.5">{selected.receiveNote}</p>}
              </div>
            </div>
          )}
          <p className="mt-5 mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('transfers.itemsTitle')}</p>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-[13px]">
              <thead className="bg-navy-900 text-left text-[11.5px] text-white">
                <tr>
                  <th className="px-3 py-2 font-semibold w-8">S/N</th>
                  <th className="px-3 py-2 font-semibold">{t('stockIn.product')}</th>
                  <th className="px-3 py-2 font-semibold">{t('inventory.unit')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('transfers.sentQty')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('transfers.receivedQty')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selected.items.map((i, n) => {
                  const p = L.product(i.productId)
                  const got = i.receivedQty
                  return (
                    <tr key={i.productId} className="even:bg-slate-50/60">
                      <td className="px-3 py-2 text-slate-400">{n + 1}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{p?.name}</td>
                      <td className="px-3 py-2 text-slate-500">{loc(L.unit(p?.unitId ?? '')?.name)}</td>
                      <td className="tabular px-3 py-2 text-right font-semibold text-slate-900">{num(i.qty)}</td>
                      <td className={cn('tabular px-3 py-2 text-right font-semibold', got == null ? 'text-slate-400' : got < i.qty ? 'text-amber-700' : 'text-emerald-700')}>
                        {got == null ? '—' : num(got)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="border-t border-line bg-slate-50 text-[12.5px] font-semibold">
                <tr>
                  <td className="px-3 py-2" colSpan={3}>
                    {t('common.total')}
                  </td>
                  <td className="tabular px-3 py-2 text-right">{num(selected.items.reduce((x, i) => x + i.qty, 0))}</td>
                  <td className="tabular px-3 py-2 text-right">{selected.items.some((i) => i.receivedQty != null) ? num(selected.items.reduce((x, i) => x + (i.receivedQty ?? 0), 0)) : '—'}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {selected.note && <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-600">{selected.note}</p>}

          <p className="mt-5 mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('transfers.historyTitle')}</p>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead className="bg-navy-900 text-left text-[11.5px] text-white">
                <tr>
                  <th className="px-3 py-2 font-semibold w-8">S/N</th>
                  <th className="px-3 py-2 font-semibold">{t('transfers.step')}</th>
                  <th className="px-3 py-2 font-semibold">{t('common.date')}</th>
                  <th className="px-3 py-2 font-semibold">{t('transfers.doneBy')}</th>
                  <th className="px-3 py-2 font-semibold">{t('transfers.details2')}</th>
                  <th className="px-3 py-2 font-semibold">{t('sign.signature')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selected.history.map((h, n) => (
                  <tr key={h.status + h.at} className="align-middle even:bg-slate-50/60">
                    <td className="px-3 py-2 text-slate-400">{n + 1}</td>
                    <td className="px-3 py-2">
                      <TransferBadge status={h.status} />
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap text-slate-600">{fmtDateTime(h.at)}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{L.user(h.by)?.name}</td>
                    <td className="px-3 py-2 text-[12px] text-slate-600">
                      {h.carrier && (
                        <span className="block">
                          {t('transfers.carrier')}: <span className="font-semibold text-slate-900">{h.carrier}</span>
                        </span>
                      )}
                      {h.note && (
                        <span className="block text-red-700">
                          {t('transfers.cancelReason')}: {h.note}
                        </span>
                      )}
                      {!h.carrier && !h.note && '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      {h.signature ? <img src={h.signature} alt={t('sign.signature')} className="h-10 max-w-[140px] object-contain" /> : <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
  // products without a selling price at every branch wait for the General Manager / Accountant
  const withStock = products.filter((p) => stockAt(p.id) - inList(p.id) > 0)
  const offered = withStock.filter((p) => p.priced !== false)
  const waiting = withStock.filter((p) => p.priced === false)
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
        {waiting.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-semibold">{t('transfers.waitingPrice', { n: waiting.length })}</p>
              <p className="mt-0.5">{waiting.map((p) => p.name).join(', ')}</p>
            </div>
          </div>
        )}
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

/** General Manager approves (and sets the selling price at the receiving branch), or the receiving branch confirms what arrived */
function TransferActionModal({ tr, action, onClose, onDone }: { tr: Transfer; action: 'approved' | 'shipped' | 'received'; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const setStatus = useData((s) => s.setTransferStatus)
  const signed = useData((s) => s.settings.transferSignatures)
  // ship: the manager's approval (with prices and quantity edits); release: the store hands the goods over
  const release = action === 'shipped' && tr.status === 'approved'
  const ship = action === 'approved' || (action === 'shipped' && !release)
  const receive = action === 'received'
  const [signature, setSignature] = useState('')
  const [carrier, setCarrier] = useState('')
  const [tried, setTried] = useState(false)
  const canPrice = ship && abilities.setPrices(user.role)
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      tr.items.map((i) => {
        const p = L.product(i.productId)
        return [i.productId, p ? String(priceAt(p, tr.toBranchId) || '') : '']
      }),
    ),
  )
  const [got, setGot] = useState<Record<string, string>>(() => Object.fromEntries(tr.items.map((i) => [i.productId, String(i.qty)])))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  // the General Manager can change quantities or remove products before approving
  const canEdit = ship && user.role === 'admin'
  const [qtys, setQtys] = useState<Record<string, string>>(() => Object.fromEntries(tr.items.map((i) => [i.productId, String(i.qty)])))
  const edited = canEdit && tr.items.some((i) => Number(qtys[i.productId] || 0) !== i.qty)
  const short = receive && tr.items.some((i) => Number(got[i.productId] || 0) < i.qty)
  const bad = !ship && tr.items.some((i) => got[i.productId] === '' || Number(got[i.productId]) > i.qty || Number(got[i.productId]) < 0)
  const save = async () => {
    setTried(true)
    if (bad) return toast.error(t(release ? 'transfers.releaseInvalid' : 'transfers.receivedInvalid'))
    if (release && !tr.items.some((i) => Number(got[i.productId] || 0) > 0)) return toast.error(t('transfers.keepOne'))
    if (release && carrier.trim().length < 2) return toast.error(t('transfers.carrierRequired'))
    if (signed && !signature) return toast.error(t('sign.required'))
    if (short && note.trim().length < 3) return toast.error(t('transfers.shortNoteRequired'))
    if (canEdit && !tr.items.some((i) => Number(qtys[i.productId] || 0) > 0)) return toast.error(t('transfers.keepOne'))
    setBusy(true)
    try {
      await setStatus(
        tr.id,
        action,
        ship
          ? {
              ...(canPrice ? { prices: tr.items.map((i) => ({ productId: i.productId, price: Number(prices[i.productId]) || 0 })).filter((x) => x.price > 0) } : {}),
              ...(edited ? { items: tr.items.map((i) => ({ productId: i.productId, qty: Number(qtys[i.productId]) || 0 })) } : {}),
              ...(signed ? { signature } : {}),
            }
          : release
            ? { items: tr.items.map((i) => ({ productId: i.productId, qty: Number(got[i.productId]) || 0 })), carrier: carrier.trim(), signature }
            : { received: tr.items.map((i) => ({ productId: i.productId, qty: Number(got[i.productId]) })), note: note.trim(), ...(signed ? { signature } : {}) },
      )
      toast.success(t('transfers.updated', { code: tr.code, status: t(`transferStatus.${action}`) }))
      onDone()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t(release ? 'transfers.releaseTitle' : ship ? (signed ? 'transfers.approveTitle' : 'transfers.shipTitle') : 'transfers.receiveTitle', { code: tr.code })}
      subtitle={`${L.branch(tr.fromBranchId)?.name} → ${L.branch(tr.toBranchId)?.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant={receive ? 'success' : 'primary'} icon={release ? PackageOpen : ship ? (signed ? BadgeCheck : Truck) : PackageCheck} loading={busy} onClick={save}>
            {t(release ? 'transfers.release' : ship ? (signed ? 'transfers.approve' : 'transfers.approveShip') : 'transfers.receive')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-slate-600">{t(release ? 'transfers.releaseHelp' : ship ? (canPrice ? 'transfers.shipPriceHelp' : 'transfers.shipText') : 'transfers.receiveHelp')}</p>
      {canEdit && <p className="mb-3 text-[12.5px] text-slate-500">{t('transfers.editHelp')}</p>}
      {/* one card per product: stacks on phones, a row on wider screens */}
      <ul className="divide-y divide-slate-100 rounded-xl border border-line">
        {tr.items.map((i) => {
          const p = L.product(i.productId)
          const less = !ship && Number(got[i.productId] || 0) < i.qty
          return (
            <li key={i.productId} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <p className="min-w-0 flex-1 text-[13px] font-medium text-slate-800">{p?.name}</p>
              <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
                <label className="flex flex-col gap-0.5 text-[11px] text-slate-500">
                  {t(ship ? 'closing.qty' : release ? 'transfers.approvedQty' : 'transfers.sentQty')}
                  {canEdit ? (
                    <span className="flex items-center gap-1">
                      <AmountInput
                        decimals
                        className={cn('tabular h-9 w-24 text-right', Number(qtys[i.productId] || 0) !== i.qty && 'border-amber-400 bg-amber-50')}
                        value={qtys[i.productId] ?? ''}
                        onValueChange={(v) => setQtys((x) => ({ ...x, [i.productId]: v }))}
                      />
                      <button
                        type="button"
                        title={t('transfers.removeLine')}
                        onClick={() => setQtys((x) => ({ ...x, [i.productId]: '0' }))}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </span>
                  ) : (
                    <span className="tabular flex h-9 items-center text-[13px] font-semibold text-slate-900">{num(i.qty)}</span>
                  )}
                </label>
                {canPrice && (
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-500">
                    {t('transfers.priceAt', { branch: L.branch(tr.toBranchId)?.name ?? '' })}
                    <AmountInput className="tabular h-9 w-32 text-right" value={prices[i.productId] ?? ''} onValueChange={(v) => setPrices((x) => ({ ...x, [i.productId]: v }))} placeholder="0" />
                  </label>
                )}
                {!ship && (
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-500">
                    {t(release ? 'transfers.takenOutQty' : 'transfers.receivedQty')}
                    <AmountInput
                      decimals
                      className={cn('tabular h-9 w-28 text-right', less && 'border-amber-400 bg-amber-50')}
                      value={got[i.productId] ?? ''}
                      onValueChange={(v) => setGot((x) => ({ ...x, [i.productId]: v }))}
                    />
                  </label>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {release && (
        <Field label={t('transfers.carrier')} required className="mt-4" error={tried && carrier.trim().length < 2 ? t('transfers.carrierRequired') : undefined}>
          <Input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder={t('transfers.carrierPh')} />
        </Field>
      )}
      {short && (
        <Field label={t('transfers.shortNote')} required className="mt-4">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('transfers.shortNotePh')} />
        </Field>
      )}
      {signed && (
        <Field label={t(release ? 'sign.releaser' : ship ? 'sign.approver' : 'sign.receiver', { name: user.name })} required className="mt-4">
          <SignaturePad onChange={setSignature} invalid={tried && !signature} />
        </Field>
      )}
    </Modal>
  )
}
