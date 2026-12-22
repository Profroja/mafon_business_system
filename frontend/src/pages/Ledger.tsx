import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Banknote, BookOpen, Landmark, Scale, Smartphone, Vault, Wallet, type LucideIcon } from 'lucide-react'
import { PageHeader } from '@/components/ui/primitives'
import { Panel, StatTile, panelTint, pt, type PanelTone } from '@/components/ui/Panel'
import { DataTable, SnTd, SnTh, type Column } from '@/components/ui/DataTable'
import { FilterSelect } from '@/components/ui/Toolbar'
import { DateRangeFilter, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { NoBranchesYet, useLookups } from '@/components/domain'
import { ExportMenu } from '@/components/ExportMenu'
import { useData } from '@/store/data'
import { companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { get } from '@/lib/api'
import { toastError } from '@/lib/errors'
import type { Cell, ReportDoc } from '@/lib/report'
import type { LedgerAccount, LedgerData, LedgerEntry } from '@/data/types'
import { cn, fmtDate, fmtDateTime, isoDay, num, tzs } from '@/lib/utils'

const ACCOUNTS: { key: LedgerAccount; icon: LucideIcon; tone: PanelTone; pill: string }[] = [
  { key: 'till', icon: Banknote, tone: 'green', pill: 'bg-emerald-100 text-emerald-800' },
  { key: 'safe', icon: Vault, tone: 'orange', pill: 'bg-amber-100 text-amber-800' },
  { key: 'bank', icon: Landmark, tone: 'blue', pill: 'bg-sky-100 text-sky-800' },
  { key: 'mobile', icon: Smartphone, tone: 'violet', pill: 'bg-violet-100 text-violet-800' },
]

/** This month so far: a ledger reads like a statement */
function monthRange(): RangeValue {
  const now = new Date()
  return { key: 'custom', from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1, 12)), to: isoDay(now) }
}

export default function Ledger() {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  // refresh when money moves anywhere in the system
  const pulse = useData(
    (s) =>
      `${s.sales.length}:${s.expenses.length}:${s.closings.length}:${s.remittances.length}:${s.editLogs.length}:${s.debts.length}:${s.money.length}:${s.sales.filter((x) => x.status === 'completed').length}`,
  )
  const [range, setRange] = useState<RangeValue>(monthRange)
  const [branch, setBranch] = useState('all')
  const [account, setAccount] = useState<'all' | LedgerAccount>('all')
  const [data, setData] = useState<LedgerData | null>(null)
  const [loading, setLoading] = useState(true)

  const wide = companyWide(user.role)
  const branchId = scope ?? (wide && branch !== 'all' ? branch : null)
  const bounds = rangeBounds(range)
  const from = bounds ? isoDay(bounds[0]) : ''
  const to = bounds ? isoDay(bounds[1]) : isoDay(new Date())

  useEffect(() => {
    let live = true
    setLoading(true)
    const q = new URLSearchParams({ to, account })
    if (from) q.set('from', from)
    if (branchId) q.set('branch', branchId)
    get<LedgerData>(`/ledger?${q}`)
      .then((d) => live && setData(d))
      .catch((e) => live && toastError(e))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [from, to, branchId, account, pulse])

  const accName = (a: LedgerAccount) => t(`ledger.acc.${a}`)
  const where = branchId ? (L.branch(branchId)?.name ?? '') : wide ? t('common.allBranches') : (L.branch(user.branchId ?? '')?.name ?? '')
  const period = `${from ? fmtDate(`${from}T12:00:00`) : t('ledger.beginning')} – ${fmtDate(`${to}T12:00:00`)}`
  const many = wide && !branchId

  const describe = (e: LedgerEntry) => {
    const d = e.details
    switch (e.kind) {
      case 'sale':
        return t('ledger.k.sale', { method: t(`payment.${d.method}`) })
      case 'sale_void':
        return t('ledger.k.saleVoid', { method: t(`payment.${d.method}`) })
      case 'expense':
        return t('ledger.k.expense', { purpose: d.purpose || '—' }) + (d.payee ? ` · ${d.payee}` : '')
      case 'expense_void':
        return t('ledger.k.expenseVoid', { purpose: d.purpose || '—' })
      case 'closing_till':
        return t('ledger.k.closingTill')
      case 'closing_bank':
        return t('ledger.k.closingBank') + (d.depositReference ? ` · ${d.depositReference}` : '')
      case 'closing_safe':
        return t('ledger.k.closingSafe')
      case 'safe_out':
        return t('ledger.k.safeOut', { to: d.recipient || '—' })
      default:
        if (e.kind === 'debt_payment' || e.kind === 'debt_payment_void') {
          const d2 = e.details as Record<string, string>
          const text = t('ledger.k.debt', { customer: d2.customer || '—', receipt: d2.receipt || '' })
          return e.kind === 'debt_payment_void' ? t('ledger.k.moneyVoid', { text }) : text
        }
        if (e.kind.startsWith('money_')) {
          const void_ = e.kind.endsWith('_void')
          const k = d.kind
          const cat = d.category ? t(`money.cat.${d.category}`) : ''
          const acc = (a?: string) => (a ? t(`ledger.acc.${a === 'mobile' ? 'mobile' : a}`) : '')
          const text =
            k === 'payment'
              ? t('ledger.k.moneyPayment', { cat, note: d.note })
              : k === 'income'
                ? t('ledger.k.moneyIncome', { cat, note: d.note })
                : k === 'transfer'
                  ? e.amountOut > 0 !== void_
                    ? t('ledger.k.moneyTransferOut', { to: acc(d.to), note: d.note })
                    : t('ledger.k.moneyTransferIn', { from: acc(d.from), note: d.note })
                  : t('ledger.k.moneyAdjustment', { note: d.note })
          return (void_ ? t('ledger.k.moneyVoid', { text }) : text) + (d.payee ? ` · ${d.payee}` : '')
        }
        return e.kind
    }
  }

  const accounts = data?.accounts ?? ACCOUNTS.map((a) => ({ account: a.key, opening: 0, in: 0, out: 0, closing: 0 }))
  const total = accounts.reduce((s, a) => ({ opening: s.opening + a.opening, in: s.in + a.in, out: s.out + a.out, closing: s.closing + a.closing }), { opening: 0, in: 0, out: 0, closing: 0 })
  const entries = useMemo(() => data?.entries ?? [], [data])
  const inTot = entries.reduce((s, e) => s + e.amountIn, 0)
  const outTot = entries.reduce((s, e) => s + e.amountOut, 0)
  const pill = (a: LedgerAccount) => (
    <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', ACCOUNTS.find((x) => x.key === a)?.pill)}>{accName(a)}</span>
  )
  const red = (v: number): Cell => (v < 0 ? { v, tone: 'red' } : v)

  const columns: Column<LedgerEntry>[] = [
    {
      key: 'date',
      header: t('common.date'),
      render: (e) => (
        <div className="whitespace-nowrap">
          <p className="text-slate-800">{fmtDate(e.date, { day: '2-digit', month: '2-digit', year: '2-digit' })}</p>
          <p className="text-[11px] text-slate-400">{e.kind.startsWith('closing') ? t('ledger.dayEnd') : fmtDateTime(e.date).split(/,\s*/).pop()}</p>
        </div>
      ),
    },
    { key: 'ref', header: t('ledger.ref'), render: (e) => <span className="font-medium whitespace-nowrap text-slate-900">{e.ref}</span> },
    ...(many ? [{ key: 'branch', header: t('common.branch'), render: (e: LedgerEntry) => <span className="text-slate-600">{L.branch(e.branchId)?.name}</span>, hideBelow: 'md' as const }] : []),
    {
      key: 'desc',
      header: t('ledger.desc'),
      render: (e) => (
        <div className="max-w-72 min-w-36">
          <p className={cn('text-slate-800', e.kind.endsWith('void') && 'text-red-700')}>{describe(e)}</p>
          {e.details.reason && <p className="text-[11px] text-slate-500">{t('ledger.reason', { reason: e.details.reason })}</p>}
        </div>
      ),
    },
    ...(account === 'all' ? [{ key: 'account', header: t('ledger.account'), render: (e: LedgerEntry) => pill(e.account) }] : []),
    {
      key: 'in',
      header: t('ledger.in'),
      align: 'right',
      render: (e) => (e.amountIn ? <span className="tabular font-medium text-emerald-700">{num(e.amountIn)}</span> : <span className="text-slate-300">—</span>),
    },
    {
      key: 'out',
      header: t('ledger.out'),
      align: 'right',
      render: (e) => (e.amountOut ? <span className="tabular font-medium text-red-600">{num(e.amountOut)}</span> : <span className="text-slate-300">—</span>),
    },
    {
      key: 'balance',
      header: t('ledger.balance'),
      align: 'right',
      render: (e) => <span className={cn('tabular font-semibold', e.balance < 0 ? 'text-red-600' : 'text-slate-900')}>{num(e.balance)}</span>,
    },
  ]

  const buildDoc = (): ReportDoc => ({
    file: `mafon-ledger-${account}-${from || 'start'}_${to}`,
    title: t('ledger.title'),
    subtitle: `${where} · ${period}`,
    meta: [
      { label: t('report.branch'), value: where },
      { label: t('report.period'), value: period },
      { label: t('ledger.account'), value: account === 'all' ? t('ledger.allAccounts') : accName(account) },
    ],
    summary: [...accounts.map((a) => ({ label: accName(a.account), value: tzs(a.closing) })), { label: t('ledger.totalMoney'), value: tzs(total.closing) }],
    sections: [
      {
        title: t('ledger.summary'),
        tables: [
          {
            headers: [t('ledger.account'), t('ledger.opening'), t('ledger.in'), t('ledger.out'), t('ledger.closing')],
            align: ['l', 'r', 'r', 'r', 'r'],
            rows: accounts.map((a) => [accName(a.account), red(a.opening), a.in, a.out, red(a.closing)]),
            foot: [t('common.total'), red(total.opening), total.in, total.out, red(total.closing)],
          },
        ],
      },
      {
        title: account === 'all' ? t('ledger.entries') : `${t('ledger.entries')} · ${accName(account)}`,
        tables: [
          {
            headers: [
              t('common.date'),
              t('ledger.ref'),
              ...(many ? [t('common.branch')] : []),
              t('ledger.desc'),
              ...(account === 'all' ? [t('ledger.account')] : []),
              t('ledger.in'),
              t('ledger.out'),
              t('ledger.balance'),
            ],
            align: ['l', 'l', ...(many ? ['l' as const] : []), 'l', ...(account === 'all' ? ['l' as const] : []), 'r', 'r', 'r'],
            rows: [
              [from ? fmtDate(`${from}T12:00:00`) : '', '', ...(many ? [''] : []), { v: t('ledger.openingRow'), tone: 'orange' }, ...(account === 'all' ? [''] : []), '', '', red(data?.opening ?? 0)],
              ...entries.map((e) => [
                fmtDateTime(e.date),
                e.ref,
                ...(many ? [L.branch(e.branchId)?.name ?? ''] : []),
                describe(e) + (e.details.reason ? ` (${t('ledger.reason', { reason: e.details.reason })})` : ''),
                ...(account === 'all' ? [accName(e.account)] : []),
                e.amountIn || '',
                e.amountOut || '',
                red(e.balance),
              ]),
            ],
            foot: [t('ledger.closingRow'), '', ...(many ? [''] : []), '', ...(account === 'all' ? [''] : []), inTot, outTot, red(data?.closing ?? 0)],
          },
        ],
      },
    ],
  })

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader title={t('ledger.title')} subtitle={t('ledger.subtitle')} actions={<ExportMenu build={buildDoc} />} />

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <DateRangeFilter value={range} onChange={setRange} withAll dates />
        {wide && !scope && (
          <FilterSelect value={branch} onChange={setBranch} active={branch !== 'all'}>
            <option value="all">{t('common.allBranches')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </FilterSelect>
        )}
        <FilterSelect value={account} onChange={(v) => setAccount(v as typeof account)} active={account !== 'all'}>
          <option value="all">{t('ledger.allAccounts')}</option>
          {ACCOUNTS.map((a) => (
            <option key={a.key} value={a.key}>
              {accName(a.key)}
            </option>
          ))}
        </FilterSelect>
        <span className="text-[13px] text-slate-500">
          {where} · {period}
        </span>
      </div>

      {/* Balances at the end of the period */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-5">
        {ACCOUNTS.map((a) => {
          const x = accounts.find((y) => y.account === a.key)!
          return <StatTile key={a.key} tone={a.tone} icon={a.icon} label={accName(a.key)} value={tzs(x.closing)} foot={t('ledger.inOut', { in: num(x.in), out: num(x.out) })} />
        })}
        <StatTile tone="navy" icon={Wallet} label={t('ledger.totalMoney')} value={tzs(total.closing)} foot={t('ledger.openingWas', { amount: num(total.opening) })} />
      </div>

      <Panel tone="teal" icon={Scale} title={t('ledger.summary')} subtitle={`${where} · ${period}`}>
        <div className="overflow-x-auto">
          <table className={pt.table}>
            <thead>
              <tr className={pt.head}>
                <SnTh className={pt.sn} />
                <th className={pt.th}>{t('ledger.account')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('ledger.opening')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('ledger.in')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('ledger.out')}</th>
                <th className={cn(pt.th, 'text-right')}>{t('ledger.closing')}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a, i) => (
                <tr key={a.account} className={pt.row}>
                  <SnTd n={i + 1} className={pt.sn} />
                  <td className={pt.td}>{pill(a.account)}</td>
                  <td className={cn(pt.td, pt.num, a.opening < 0 ? 'text-red-600' : 'text-slate-700')}>{num(a.opening)}</td>
                  <td className={cn(pt.td, pt.num, 'text-emerald-700')}>{num(a.in)}</td>
                  <td className={cn(pt.td, pt.num, 'text-red-600')}>{num(a.out)}</td>
                  <td className={cn(pt.td, pt.num, 'font-semibold', a.closing < 0 ? 'text-red-600' : 'text-slate-900')}>{num(a.closing)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={cn(pt.foot, panelTint.teal)}>
                <td colSpan={2} className={pt.td}>
                  {t('common.total')}
                </td>
                <td className={cn(pt.td, pt.num)}>{num(total.opening)}</td>
                <td className={cn(pt.td, pt.num, 'text-emerald-700')}>{num(total.in)}</td>
                <td className={cn(pt.td, pt.num, 'text-red-600')}>{num(total.out)}</td>
                <td className={cn(pt.td, pt.num)}>{num(total.closing)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>

      <Panel
        tone="navy"
        icon={BookOpen}
        title={account === 'all' ? t('ledger.entries') : `${t('ledger.entries')} · ${accName(account)}`}
        subtitle={`${where} · ${period} · ${t('ledger.count', { count: entries.length })}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-amber-50/60 px-4 py-2.5 text-[13px]">
          <span className="text-amber-900">{from ? t('ledger.openingOn', { date: fmtDate(`${from}T12:00:00`) }) : t('ledger.openingRow')}</span>
          <span className="tabular font-semibold text-amber-900">{tzs(data?.opening ?? 0)}</span>
        </div>
        <DataTable
          rows={entries}
          columns={columns}
          rowKey={(e) => e.id}
          serial
          compact
          pageSize={50}
          emptyTitle={loading ? t('ledger.loading') : t('ledger.empty')}
          footLabel={t('ledger.closingRow')}
          foot={{
            in: <span className="tabular text-emerald-700">{num(inTot)}</span>,
            out: <span className="tabular text-red-600">{num(outTot)}</span>,
            balance: <span className="tabular">{num(data?.closing ?? 0)}</span>,
          }}
        />
      </Panel>
    </div>
  )
}
