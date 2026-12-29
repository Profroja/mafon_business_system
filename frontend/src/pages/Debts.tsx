import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Banknote, Check, Clock, Eye, FileClock, HandCoins, Plus, Trash2, Wallet, X } from 'lucide-react'
import { AmountInput, Button, Field, Input, PageHeader } from '@/components/ui/primitives'
import { Panel, StatTile } from '@/components/ui/Panel'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { Modal } from '@/components/ui/overlays'
import { NoBranchesYet, useLookups } from '@/components/domain'
import { ReasonDialog } from '@/components/EditLog'
import { useReceiptViewer } from '@/components/ReceiptViewer'
import { AttachmentPicker, type Attachment } from '@/components/AttachmentPicker'
import { ExportMenu } from '@/components/ExportMenu'
import { NewDebtWizard } from '@/components/NewDebtWizard'
import { useData } from '@/store/data'
import { companyWide, useCurrentUser, useScopeBranch, granted } from '@/store/session'
import { confirmAlert, toast } from '@/lib/alert'
import { errorMessage, toastError } from '@/lib/errors'
import { inRange } from '@/lib/analytics'
import type { ReportDoc } from '@/lib/report'
import type { DebtPayment, Sale } from '@/data/types'
import { cn, fmtDate, fmtDateTime, isoDay, num, tzs, qtyText } from '@/lib/utils'

type DebtState = 'waitAcc' | 'waitGm' | 'rejected' | 'unpaid' | 'partly' | 'paid' | 'overdue'
const TINT: Record<DebtState, string> = {
  waitAcc: 'bg-sky-100 text-sky-800',
  waitGm: 'bg-indigo-100 text-indigo-800',
  rejected: 'bg-slate-200 text-slate-700',
  unpaid: 'bg-orange-100 text-orange-800',
  partly: 'bg-amber-100 text-amber-800',
  paid: 'bg-emerald-100 text-emerald-800',
  overdue: 'bg-red-100 text-red-700',
}

interface Row {
  sale: Sale
  paid: number
  balance: number
  state: DebtState
  daysLeft: number | null
}

const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000)

/** Customer / company tender debts: goods taken on credit, paid later by the due date */
export default function Debts() {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const sales = useData((s) => s.sales)
  const debts = useData((s) => s.debts)
  const decideCredit = useData((s) => s.decideCredit)
  const [range, setRange] = useState<RangeValue>(defaultRange('all'))
  const [branch, setBranch] = useState('all')
  const [state, setState] = useState('open')
  const [q, setQ] = useState('')
  const [paying, setPaying] = useState<Row | null>(null)
  const [viewing, setViewing] = useState<Row | null>(null)
  const [creating, setCreating] = useState(false)
  const [receiptBtn, receiptViewer] = useReceiptViewer()
  const today = isoDay(new Date())
  const wide = companyWide(user.role)
  const branchId = scope ?? (wide && branch !== 'all' ? branch : null)
  const canPay = user.role === 'accountant' || user.role === 'branch_manager' || user.role === 'sales' || granted(user, 'debts')
  // the branch records a new debt (goods leave its store after approval)
  const canCreate = (user.role === 'branch_manager' || user.role === 'sales' || granted(user, 'debts')) && !!user.branchId

  const all = useMemo<Row[]>(() => {
    return sales
      .filter((s) => s.paymentMethod === 'credit' && s.status !== 'draft' && s.status !== 'cancelled')
      .map((sale) => {
        const paid = debts.filter((d) => d.saleId === sale.id).reduce((a, d) => a + d.amount, 0)
        const balance = sale.total - paid
        const daysLeft = sale.dueDate ? daysBetween(today, sale.dueDate) : null
        const state: DebtState =
          sale.status === 'credit_acc'
            ? 'waitAcc'
            : sale.status === 'credit_gm'
              ? 'waitGm'
              : sale.status === 'rejected'
                ? 'rejected'
                : balance <= 0
                  ? 'paid'
                  : daysLeft !== null && daysLeft < 0
                    ? 'overdue'
                    : paid > 0
                      ? 'partly'
                      : 'unpaid'
        return { sale, paid, balance, state, daysLeft }
      })
  }, [sales, debts, today])

  const rows = useMemo(() => {
    const b = rangeBounds(range)
    const s = q.trim().toLowerCase()
    const open: DebtState[] = ['waitAcc', 'waitGm', 'unpaid', 'partly', 'overdue']
    return all
      .filter(
        (r) =>
          (!branchId || r.sale.branchId === branchId) &&
          (!b || inRange(r.sale.date, b)) &&
          (state === 'all' || (state === 'open' ? open.includes(r.state) : state === 'waiting' ? r.state === 'waitAcc' || r.state === 'waitGm' : r.state === state)) &&
          (!s || [r.sale.receiptNo, L.customer(r.sale.customerId)?.name ?? '', r.sale.creditNote ?? ''].some((x) => x.toLowerCase().includes(s))),
      )
      .sort((a, b) => (a.state === 'overdue' ? 0 : 1) - (b.state === 'overdue' ? 0 : 1) || (a.sale.dueDate ?? '').localeCompare(b.sale.dueDate ?? ''))
  }, [all, branchId, range, state, q, L])

  const mine = all.filter((r) => !branchId || r.sale.branchId === branchId)
  const live = mine.filter((r) => r.sale.status === 'completed')
  const outstanding = live.reduce((a, r) => a + Math.max(0, r.balance), 0)
  const overdue = live.filter((r) => r.state === 'overdue')
  const waiting = mine.filter((r) => r.state === 'waitAcc' || r.state === 'waitGm')
  const month = today.slice(0, 7)
  const collected = debts.filter((d) => (!branchId || d.branchId === branchId) && isoDay(new Date(d.date)).startsWith(month)).reduce((a, d) => a + d.amount, 0)

  const decide = async (r: Row, approve: boolean) => {
    const cust = L.customer(r.sale.customerId)?.name ?? ''
    const rows: [string, string][] = [
      [t('debts.customer'), cust],
      [t('common.amount'), tzs(r.sale.total)],
      [t('debts.dueDate'), r.sale.dueDate ? fmtDate(`${r.sale.dueDate}T12:00:00`) : ''],
      [t('common.branch'), L.branch(r.sale.branchId)?.name ?? ''],
      ...(r.sale.creditNote ? ([[t('debts.note'), r.sale.creditNote]] as [string, string][]) : []),
    ]
    if (approve) {
      const ok = await confirmAlert({
        title: t(r.sale.status === 'credit_acc' ? 'debts.approveAccTitle' : 'debts.approveGmTitle', { receipt: r.sale.receiptNo }),
        text: t(r.sale.status === 'credit_acc' ? 'debts.approveAccText' : 'debts.approveGmText'),
        rows,
        confirmLabel: t('debts.approve'),
        action: () => decideCredit(r.sale.id, 'approve'),
        describeError: errorMessage,
      })
      if (ok) toast.success(t(r.sale.status === 'credit_acc' ? 'debts.sentToGm' : 'debts.approved', { receipt: r.sale.receiptNo }))
    } else setRejecting(r)
  }
  const [rejecting, setRejecting] = useState<Row | null>(null)

  const statusCell = (r: Row) => (
    <div>
      <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', TINT[r.state])}>{t(`debts.state.${r.state}`)}</span>
      {r.sale.status === 'completed' && r.balance > 0 && r.daysLeft !== null && (
        <p className={cn('mt-0.5 text-[11px]', r.daysLeft < 0 ? 'font-semibold text-red-600' : r.daysLeft <= 7 ? 'text-amber-700' : 'text-slate-400')}>
          {r.daysLeft < 0 ? t('debts.daysLate', { n: -r.daysLeft }) : r.daysLeft === 0 ? t('debts.dueToday') : t('debts.daysLeft', { n: r.daysLeft })}
        </p>
      )}
    </div>
  )

  const columns: Column<Row>[] = [
    {
      key: 'created',
      header: t('debts.created'),
      render: (r) => {
        const at = r.sale.createdAt ?? r.sale.date
        return (
          <div className="whitespace-nowrap">
            <p className="font-medium text-slate-900">{fmtDate(at)}</p>
            <p className="text-xs text-slate-400">{fmtDateTime(at).split(', ').pop()}</p>
          </div>
        )
      },
      sortValue: (r) => r.sale.createdAt ?? r.sale.date,
    },
    {
      key: 'receipt',
      header: t('debts.sale'),
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{r.sale.receiptNo}</p>
          {r.sale.status === 'completed' && <p className="text-xs text-slate-400">{t('debts.goodsLeft', { date: fmtDate(r.sale.date) })}</p>}
        </div>
      ),
      sortValue: (r) => r.sale.receiptNo,
    },
    {
      key: 'customer',
      header: t('debts.customer'),
      render: (r) => {
        const c = L.customer(r.sale.customerId)
        return (
          <div className="min-w-40">
            <p className="font-medium text-slate-900">{c?.name ?? '—'}</p>
            <p className="text-xs text-slate-500">{[c?.phone, r.sale.creditNote].filter(Boolean).join(' · ')}</p>
          </div>
        )
      },
      sortValue: (r) => L.customer(r.sale.customerId)?.name ?? '',
    },
    { key: 'branch', header: t('common.branch'), render: (r) => L.branch(r.sale.branchId)?.name },
    {
      key: 'due',
      header: t('debts.dueDate'),
      render: (r) => <span className={cn('whitespace-nowrap', r.state === 'overdue' && 'font-semibold text-red-600')}>{r.sale.dueDate ? fmtDate(`${r.sale.dueDate}T12:00:00`) : '—'}</span>,
      sortValue: (r) => r.sale.dueDate ?? '',
    },
    { key: 'total', header: t('debts.total'), align: 'right', render: (r) => num(r.sale.total), sortValue: (r) => r.sale.total },
    { key: 'paid', header: t('debts.paid'), align: 'right', render: (r) => <span className="text-emerald-700">{num(r.paid)}</span>, sortValue: (r) => r.paid },
    {
      key: 'balance',
      header: t('debts.balance'),
      align: 'right',
      render: (r) => <span className={cn('font-semibold', r.balance > 0 && r.sale.status === 'completed' ? 'text-red-600' : 'text-slate-500')}>{num(Math.max(0, r.balance))}</span>,
      sortValue: (r) => r.balance,
    },
    { key: 'status', header: t('common.status'), render: statusCell },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5 whitespace-nowrap">
          {((r.state === 'waitAcc' && user.role === 'accountant') || (r.state === 'waitGm' && user.role === 'admin')) && (
            <>
              <Button size="sm" variant="success" icon={Check} onClick={() => decide(r, true)}>
                {t('debts.approve')}
              </Button>
              <Button size="sm" variant="outline" icon={X} title={t('debts.reject')} aria-label={t('debts.reject')} onClick={() => decide(r, false)} />
            </>
          )}
          {canPay && r.sale.status === 'completed' && r.balance > 0 && (
            <Button size="sm" icon={HandCoins} onClick={() => setPaying(r)}>
              {t('debts.recordPayment')}
            </Button>
          )}
          <Button size="sm" variant="outline" icon={Eye} title={t('common.view')} aria-label={t('common.view')} onClick={() => setViewing(r)} />
        </div>
      ),
    },
  ]

  // Payments received in the period, and where the money went
  const saleOf = (d: DebtPayment) => sales.find((s) => s.id === d.saleId)
  // filters of the payments table: by sale, by customer, or by typing
  const [paySale, setPaySale] = useState('all')
  const [payCust, setPayCust] = useState('all')
  const [payQ, setPayQ] = useState('')
  const payBase = useMemo(() => {
    const b = rangeBounds(range)
    return debts.filter((d) => (!branchId || d.branchId === branchId) && (!b || inRange(d.date, b)))
  }, [debts, branchId, range])
  const paySales = useMemo(() => [...new Set(payBase.map((d) => d.saleId))].map((id) => sales.find((s) => s.id === id)).filter((s): s is Sale => !!s), [payBase, sales])
  const payCustomers = useMemo(() => [...new Set(paySales.map((s) => s.customerId).filter(Boolean))] as string[], [paySales])
  const payRows = useMemo(() => {
    const s = payQ.trim().toLowerCase()
    return payBase
      .filter((d) => {
        const sale = saleOf(d)
        return (
          (paySale === 'all' || d.saleId === paySale) &&
          (payCust === 'all' || sale?.customerId === payCust) &&
          (!s || [d.code, d.reference, sale?.receiptNo ?? '', sale?.creditNote ?? '', L.customer(sale?.customerId ?? null)?.name ?? ''].some((x) => x.toLowerCase().includes(s)))
        )
      })
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [payBase, paySale, payCust, payQ, sales, L]) // eslint-disable-line react-hooks/exhaustive-deps
  const rowOfSale = (id: string) => all.find((r) => r.sale.id === id)
  const payColumns: Column<DebtPayment>[] = [
    {
      key: 'date',
      header: t('common.date'),
      render: (d) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{d.code}</p>
          <p className="text-xs text-slate-400">{fmtDateTime(d.date)}</p>
        </div>
      ),
      sortValue: (d) => d.date,
    },
    {
      key: 'sale',
      header: t('debts.paidFor'),
      render: (d) => {
        const sale = saleOf(d)
        const r = rowOfSale(d.saleId)
        return (
          <button type="button" onClick={() => r && setViewing(r)} className="cursor-pointer text-left whitespace-nowrap hover:underline" title={t('common.view')}>
            <span className="block font-medium text-navy-800">{sale?.receiptNo ?? '—'}</span>
            <span className="text-xs text-slate-500">
              {sale ? `${fmtDate(sale.date)} · ${t('debts.total')} ${num(sale.total)}` : ''}
              {r && r.sale.status === 'completed' ? ` · ${t('debts.balance')} ${num(Math.max(0, r.balance))}` : ''}
            </span>
          </button>
        )
      },
      sortValue: (d) => saleOf(d)?.receiptNo ?? '',
    },
    {
      key: 'customer',
      header: t('debts.customer'),
      render: (d) => {
        const sale = saleOf(d)
        return (
          <div className="min-w-36">
            <p className="text-slate-900">{L.customer(sale?.customerId ?? null)?.name ?? '—'}</p>
            {sale?.creditNote && <p className="text-xs text-slate-400">{sale.creditNote}</p>}
          </div>
        )
      },
      sortValue: (d) => L.customer(saleOf(d)?.customerId ?? null)?.name ?? '',
    },
    { key: 'branch', header: t('common.branch'), render: (d) => L.branch(d.branchId)?.name },
    {
      key: 'where',
      header: t('debts.where'),
      render: (d) => (
        <div>
          <p className="text-slate-800">{t(`debts.method.${d.method}`)}</p>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            {d.reference}
            {receiptBtn(d.receiptUrl, `${t('debts.slip')} · ${d.code}`, t('debts.slip'))}
          </p>
        </div>
      ),
    },
    { key: 'amount', header: t('common.amount'), align: 'right', render: (d) => <span className="font-semibold text-emerald-700">{num(d.amount)}</span>, sortValue: (d) => d.amount },
    { key: 'by', header: t('debts.recordedBy'), render: (d) => <span className="text-slate-600">{L.user(d.recordedBy)?.name}</span> },
  ]

  const where = branchId ? (L.branch(branchId)?.name ?? '') : t('common.allBranches')
  const b = rangeBounds(range)
  const period = b ? `${fmtDate(b[0])} – ${fmtDate(b[1])}` : t('common.all')
  const buildDoc = (): ReportDoc => ({
    file: `mafon-debts-${today}`,
    title: t('debts.title'),
    subtitle: `${where} · ${period}`,
    meta: [
      { label: t('report.branch'), value: where },
      { label: t('report.period'), value: period },
    ],
    summary: [
      { label: t('debts.outstanding'), value: tzs(outstanding) },
      { label: t('debts.overdue'), value: tzs(overdue.reduce((a, r) => a + r.balance, 0)) },
      { label: t('debts.collectedMonth'), value: tzs(collected) },
    ],
    sections: [
      {
        title: t('debts.title'),
        tables: [
          {
            headers: [t('debts.sale'), t('debts.created'), t('debts.customer'), t('common.branch'), t('debts.dueDate'), t('debts.total'), t('debts.paid'), t('debts.balance'), t('common.status')],
            align: ['l', 'l', 'l', 'l', 'l', 'r', 'r', 'r', 'l'],
            rows: rows.map((r) => [
              r.sale.receiptNo,
              fmtDate(r.sale.createdAt ?? r.sale.date),
              `${L.customer(r.sale.customerId)?.name ?? ''}${r.sale.creditNote ? ` · ${r.sale.creditNote}` : ''}`,
              L.branch(r.sale.branchId)?.name ?? '',
              r.sale.dueDate ? fmtDate(`${r.sale.dueDate}T12:00:00`) : '',
              r.sale.total,
              r.paid,
              r.state === 'overdue' ? { v: Math.max(0, r.balance), tone: 'red' as const } : Math.max(0, r.balance),
              t(`debts.state.${r.state}`),
            ]),
            foot: [t('common.total'), '', '', '', '', rows.reduce((a, r) => a + r.sale.total, 0), rows.reduce((a, r) => a + r.paid, 0), rows.reduce((a, r) => a + Math.max(0, r.balance), 0), ''],
            empty: t('debts.empty'),
          },
        ],
      },
      {
        title: t('debts.paymentsTitle'),
        tables: [
          {
            headers: [t('common.date'), t('debts.code'), t('debts.paidFor'), t('debts.customer'), t('common.branch'), t('debts.where'), t('debts.reference'), t('common.amount')],
            align: ['l', 'l', 'l', 'l', 'l', 'l', 'l', 'r'],
            rows: payRows.map((d) => [
              fmtDateTime(d.date),
              d.code,
              saleOf(d)?.receiptNo ?? '',
              L.customer(saleOf(d)?.customerId ?? null)?.name ?? '',
              L.branch(d.branchId)?.name ?? '',
              t(`debts.method.${d.method}`),
              d.reference || '—',
              d.amount,
            ]),
            foot: [t('common.total'), '', '', '', '', '', '', payRows.reduce((a, d) => a + d.amount, 0)],
            empty: t('debts.noPayments'),
          },
        ],
      },
    ],
  })

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('debts.title')}
        subtitle={t('debts.subtitle')}
        actions={
          <>
            <ExportMenu build={buildDoc} />
            {canCreate && (
              <Button icon={Plus} onClick={() => setCreating(true)}>
                {t('debts.w.newDebt')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatTile tone="rose" icon={Wallet} label={t('debts.outstanding')} value={tzs(outstanding)} foot={t('debts.outstandingFoot', { n: live.filter((r) => r.balance > 0).length })} />
        <StatTile tone="orange" icon={AlertTriangle} label={t('debts.overdue')} value={tzs(overdue.reduce((a, r) => a + r.balance, 0))} foot={t('debts.overdueFoot', { n: overdue.length })} />
        <StatTile tone="blue" icon={Clock} label={t('debts.waiting')} value={num(waiting.length)} foot={t('debts.waitingFoot', { amount: num(waiting.reduce((a, r) => a + r.sale.total, 0)) })} />
        <StatTile tone="green" icon={Banknote} label={t('debts.collectedMonth')} value={tzs(collected)} foot={t('debts.collectedFoot')} />
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <DateRangeFilter value={range} onChange={setRange} withAll dates />
        {wide && !scope && (
          <FilterSelect value={branch} onChange={setBranch} active={branch !== 'all'}>
            <option value="all">{t('common.allBranches')}</option>
            {branches.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </FilterSelect>
        )}
        <FilterSelect value={state} onChange={setState} active={state !== 'open'}>
          <option value="open">{t('debts.filterOpen')}</option>
          <option value="all">{t('debts.filterAll')}</option>
          <option value="waiting">{t('debts.filterWaiting')}</option>
          <option value="overdue">{t('debts.state.overdue')}</option>
          <option value="partly">{t('debts.state.partly')}</option>
          <option value="unpaid">{t('debts.state.unpaid')}</option>
          <option value="paid">{t('debts.state.paid')}</option>
          <option value="rejected">{t('debts.state.rejected')}</option>
        </FilterSelect>
        <SearchBox value={q} onChange={setQ} placeholder={t('debts.search')} />
      </div>

      <Panel tone="rose" icon={FileClock} title={t('debts.title')} subtitle={`${where} · ${period}`}>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.sale.id}
          serial
          compact
          emptyTitle={t('debts.empty')}
          footLabel={t('common.total')}
          foot={{
            total: <span className="tabular">{num(rows.reduce((a, r) => a + r.sale.total, 0))}</span>,
            paid: <span className="tabular text-emerald-700">{num(rows.reduce((a, r) => a + r.paid, 0))}</span>,
            balance: <span className="tabular text-red-600">{num(rows.filter((r) => r.sale.status === 'completed').reduce((a, r) => a + Math.max(0, r.balance), 0))}</span>,
          }}
        />
        <p className="border-t border-line px-4 py-2.5 text-xs text-slate-500">{t('debts.footNote')}</p>
      </Panel>

      <Panel tone="green" icon={Banknote} title={t('debts.paymentsTitle')} subtitle={`${where} · ${period}`}>
        <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center">
          <FilterSelect
            value={payCust}
            onChange={(v) => {
              setPayCust(v)
              setPaySale('all')
            }}
            active={payCust !== 'all'}
          >
            <option value="all">{t('debts.allCustomers')}</option>
            {payCustomers.map((id) => (
              <option key={id} value={id}>
                {L.customer(id)?.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={paySale} onChange={setPaySale} active={paySale !== 'all'}>
            <option value="all">{t('debts.allSales')}</option>
            {paySales
              .filter((s) => payCust === 'all' || s.customerId === payCust)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.receiptNo} · {L.customer(s.customerId)?.name} · {num(s.total)}
                </option>
              ))}
          </FilterSelect>
          <SearchBox value={payQ} onChange={setPayQ} placeholder={t('debts.paySearch')} />
        </div>
        <DataTable
          rows={payRows}
          columns={payColumns}
          rowKey={(d) => d.id}
          serial
          compact
          emptyTitle={t('debts.noPayments')}
          footLabel={t('common.total')}
          foot={{ amount: <span className="tabular text-emerald-700">{num(payRows.reduce((a, d) => a + d.amount, 0))}</span> }}
        />
      </Panel>

      {creating && <NewDebtWizard onClose={() => setCreating(false)} />}
      {paying && <PaymentModal row={paying} onClose={() => setPaying(null)} />}
      {viewing && <DebtView row={viewing} onClose={() => setViewing(null)} />}
      {rejecting && (
        <ReasonDialog
          title={t('debts.rejectTitle', { receipt: rejecting.sale.receiptNo })}
          message={t('debts.rejectText', { customer: L.customer(rejecting.sale.customerId)?.name ?? '', amount: num(rejecting.sale.total) })}
          confirmLabel={t('debts.reject')}
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => {
            await decideCredit(rejecting.sale.id, 'reject', reason)
            toast.success(t('debts.rejectedToast', { receipt: rejecting.sale.receiptNo }))
            setRejecting(null)
          }}
        />
      )}
      {receiptViewer}
    </div>
  )
}

/** Record money a customer paid towards a debt, and where it went */
function PaymentModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const add = useData((s) => s.addDebtPayment)
  const [amount, setAmount] = useState(String(row.balance))
  const [method, setMethod] = useState<DebtPayment['method']>('cash')
  const [date, setDate] = useState(isoDay(new Date()))
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<Attachment | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const value = Number(amount) || 0

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!(value > 0)) e.amount = t('validation.positive')
    else if (value > row.balance) e.amount = t('debts.tooMuch', { amount: num(row.balance) })
    if (method !== 'cash' && !file) e.file = t('debts.slipRequired')
    setErrors(e)
    if (Object.keys(e).length) return
    const now = new Date()
    const d = date === isoDay(now) ? now : new Date(`${date}T${now.toTimeString().slice(0, 8)}`)
    const ok = await confirmAlert({
      title: t('debts.confirmPayTitle'),
      rows: [
        [t('debts.customer'), L.customer(row.sale.customerId)?.name ?? ''],
        [t('debts.sale'), row.sale.receiptNo],
        [t('common.amount'), tzs(value)],
        [t('debts.where'), t(`debts.method.${method}`)],
        [t('common.date'), fmtDate(d.toISOString())],
        [t('debts.leftAfter'), tzs(row.balance - value)],
      ],
      confirmLabel: t('debts.savePayment'),
      action: () => add({ saleId: row.sale.id, amount: value, method, date: d.toISOString(), reference: reference.trim(), note: note.trim(), receiptFile: file?.url ?? null }),
      describeError: errorMessage,
    })
    if (!ok) return
    toast.success(t('debts.paymentSaved'))
    onClose()
  }

  return (
    <Modal
      open
      centered
      onClose={onClose}
      title={t('debts.recordPayment')}
      subtitle={`${L.customer(row.sale.customerId)?.name ?? ''} · ${row.sale.receiptNo} · ${t('debts.balance')}: ${tzs(row.balance)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('debts.amountPaid')} required error={errors.amount}>
          <AmountInput value={amount} onValueChange={setAmount} suffix="TZS" invalid={!!errors.amount} className="tabular" />
        </Field>
        <Field label={t('common.date')} required>
          <Input type="date" value={date} max={isoDay(new Date())} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('debts.where')} required className="sm:col-span-2">
          <div className="grid grid-cols-3 gap-2">
            {(['cash', 'bank', 'mobile'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={cn(
                  'cursor-pointer rounded-lg border px-2 py-2.5 text-center text-[12.5px] font-medium',
                  method === m ? 'border-navy-700 bg-navy-50 text-navy-900 ring-1 ring-navy-700' : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {t(`debts.method.${m}`)}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{t(`debts.methodHelp.${method}`)}</p>
        </Field>
        <Field label={t('debts.reference')}>
          <Input value={reference} maxLength={60} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={t('debts.referencePh')} />
        </Field>
        <Field label={t('debts.note')}>
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field label={t(method === 'cash' ? 'debts.receiptOptional' : 'debts.slip')} required={method !== 'cash'} error={errors.file} className="sm:col-span-2">
          <AttachmentPicker value={file} onChange={setFile} invalid={!!errors.file} />
        </Field>
      </div>
    </Modal>
  )
}

/** One debt: the credit sale, its approvals and every payment */
function DebtView({ row, onClose }: { row: Row; onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const debts = useData((s) => s.debts)
  const remove = useData((s) => s.removeDebtPayment)
  const [deleting, setDeleting] = useState<DebtPayment | null>(null)
  const [receiptBtn, receiptViewer] = useReceiptViewer()
  const s = row.sale
  const pays = debts.filter((d) => d.saleId === s.id).sort((a, b) => a.date.localeCompare(b.date))
  const line = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-4 py-1">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-right font-medium text-slate-900">{v}</dd>
    </div>
  )
  return (
    <Modal open size="lg" onClose={onClose} title={`${s.receiptNo} · ${L.customer(s.customerId)?.name ?? ''}`} subtitle={t(`debts.state.${row.state}`)}>
      <div className="grid gap-4 md:grid-cols-2">
        <dl className="rounded-xl border border-line p-4 text-sm">
          {line(t('common.branch'), L.branch(s.branchId)?.name)}
          {line(t('debts.soldBy'), L.user(s.sellerId)?.name)}
          {line(t('common.date'), fmtDateTime(s.date))}
          {line(t('debts.dueDate'), s.dueDate ? fmtDate(`${s.dueDate}T12:00:00`) : '—')}
          {s.creditNote && line(t('debts.note'), s.creditNote)}
          {line(t('debts.accApproval'), s.accApprovedBy ? `${L.user(s.accApprovedBy)?.name} · ${fmtDateTime(s.accApprovedAt!)}` : '—')}
          {line(t('debts.gmApproval'), s.gmApprovedBy ? `${L.user(s.gmApprovedBy)?.name} · ${fmtDateTime(s.gmApprovedAt!)}` : '—')}
          {s.rejectReason && line(t('debts.rejectedBecause'), `${s.rejectReason} (${L.user(s.rejectedBy ?? null)?.name ?? ''})`)}
        </dl>
        <dl className="rounded-xl border border-line p-4 text-sm">
          {s.items.map((it, i) => (
            <div key={`${it.productId}-${i}`}>{line(`${L.product(it.productId)?.name ?? ''} × ${qtyText(it)}`, num(it.qty * it.price))}</div>
          ))}
          <div className="mt-2 border-t border-line pt-2">
            {line(t('debts.total'), tzs(s.total))}
            {line(t('debts.paid'), <span className="text-emerald-700">{tzs(row.paid)}</span>)}
            {line(t('debts.balance'), <span className="text-red-600">{tzs(Math.max(0, row.balance))}</span>)}
          </div>
        </dl>
      </div>
      <h3 className="mt-5 mb-2 text-sm font-semibold text-slate-900">{t('debts.paymentsTitle')}</h3>
      {pays.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line text-sm">
          {pays.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div>
                <p className="font-medium text-slate-900">
                  {d.code} · {t(`debts.method.${d.method}`)}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  {fmtDateTime(d.date)} · {L.user(d.recordedBy)?.name} {d.reference && `· ${d.reference}`} {receiptBtn(d.receiptUrl, `${t('debts.slip')} · ${d.code}`, t('debts.slip'))}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="tabular font-semibold text-emerald-700">{num(d.amount)}</span>
                {user.role === 'admin' && <Button size="sm" variant="outline" icon={Trash2} title={t('debts.deletePayment')} aria-label={t('debts.deletePayment')} onClick={() => setDeleting(d)} />}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-slate-500">{t('debts.noPayments')}</p>
      )}
      {deleting && (
        <ReasonDialog
          title={t('debts.deletePaymentTitle', { code: deleting.code })}
          message={t('debts.deletePaymentText', { amount: num(deleting.amount) })}
          confirmLabel={t('debts.deletePayment')}
          onClose={() => setDeleting(null)}
          onConfirm={async (reason) => {
            try {
              await remove(deleting.id, reason)
              toast.success(t('debts.paymentDeleted', { code: deleting.code }))
              setDeleting(null)
            } catch (e) {
              toastError(e)
            }
          }}
        />
      )}
      {receiptViewer}
    </Modal>
  )
}
