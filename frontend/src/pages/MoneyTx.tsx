import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, Clock, Landmark, Paperclip, Plus, SlidersHorizontal, Smartphone, Trash2, Vault, X, type LucideIcon } from 'lucide-react'
import { AmountInput, Button, Field, Input, PageHeader, Select, Textarea } from '@/components/ui/primitives'
import { Panel, StatTile } from '@/components/ui/Panel'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { Modal } from '@/components/ui/overlays'
import { NoBranchesYet, useLookups } from '@/components/domain'
import { ReasonDialog } from '@/components/EditLog'
import { useReceiptViewer } from '@/components/ReceiptViewer'
import { ExportMenu } from '@/components/ExportMenu'
import { useData } from '@/store/data'
import { companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { confirmAlert, toast } from '@/lib/alert'
import { errorMessage } from '@/lib/errors'
import { fileToDataUrl, get } from '@/lib/api'
import { inRange } from '@/lib/analytics'
import { safeBalance } from '@/lib/money'
import type { ReportDoc } from '@/lib/report'
import type { LedgerData, MoneyAccount, MoneyKind, MoneyTransaction } from '@/data/types'
import { cn, fmtDate, isoDay, num, tzs } from '@/lib/utils'

const KINDS: { key: MoneyKind; icon: LucideIcon; tint: string }[] = [
  { key: 'payment', icon: ArrowUpRight, tint: 'bg-red-50 text-red-700' },
  { key: 'income', icon: ArrowDownLeft, tint: 'bg-emerald-50 text-emerald-700' },
  { key: 'transfer', icon: ArrowLeftRight, tint: 'bg-sky-50 text-sky-700' },
  { key: 'adjustment', icon: SlidersHorizontal, tint: 'bg-amber-50 text-amber-800' },
]
const PAYMENT_CATS = ['payroll', 'purchase', 'rent', 'tax', 'utilities', 'transport', 'bank_charges', 'other']
const INCOME_CATS = ['capital', 'loan', 'other_income']
const ACCOUNTS: MoneyAccount[] = ['bank', 'mobile', 'safe']

const STATUS_TINT = { pending: 'bg-orange-100 text-orange-800', approved: 'bg-emerald-100 text-emerald-800', rejected: 'bg-red-100 text-red-700' }

/** Money that waits for the General Manager: payments, and corrections that take money out */
const needsApproval = (kind: MoneyKind, from: string) => kind === 'payment' || (kind === 'adjustment' && !!from)

export default function MoneyTx() {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const all = useData((s) => s.money)
  const decide = useData((s) => s.decideMoney)
  const remove = useData((s) => s.removeMoney)
  const pulse = useData((s) => `${s.sales.length}:${s.expenses.length}:${s.closings.length}:${s.money.length}:${s.money.filter((m) => m.status === 'approved').length}:${s.debts.length}`)
  const [range, setRange] = useState<RangeValue>(defaultRange('30'))
  const [kind, setKind] = useState('all')
  const [status, setStatus] = useState('all')
  const [branch, setBranch] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState<MoneyTransaction | null>(null)
  const [ledger, setLedger] = useState<LedgerData | null>(null)
  const [receiptBtn, receiptViewer] = useReceiptViewer()

  const isGM = user.role === 'admin'
  const canRecord = user.role === 'admin' || user.role === 'accountant'
  const wide = companyWide(user.role)
  const branchId = scope ?? (wide && branch !== 'all' ? branch : null)

  // current balances (company bank and Lipa Namba; safes per branch) from the ledger
  useEffect(() => {
    let live = true
    get<LedgerData>(`/ledger${branchId ? `?branch=${branchId}` : ''}`)
      .then((d) => live && setLedger(d))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [branchId, pulse])
  const bal = (a: MoneyAccount) => ledger?.accounts.find((x) => x.account === a)?.closing ?? 0

  const rows = useMemo(() => {
    const b = rangeBounds(range)
    const s = q.trim().toLowerCase()
    return all
      .filter(
        (m) =>
          (!b || inRange(m.date, b)) &&
          (!branchId || m.branchId === branchId) &&
          (kind === 'all' || m.kind === kind) &&
          (status === 'all' || m.status === status) &&
          (!s || [m.code, m.note, m.payee, m.reference].some((x) => x.toLowerCase().includes(s))),
      )
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [all, range, branchId, kind, status, q])
  const waiting = all.filter((m) => m.status === 'pending' && (!branchId || m.branchId === branchId))

  const accLabel = (a: string, bId?: string) => (a === 'safe' ? `${t('money.acc.safe')}${bId ? ` · ${L.branch(bId)?.name ?? ''}` : ''}` : t(`money.acc.${a}`))
  const catLabel = (m: Pick<MoneyTransaction, 'kind' | 'category'>) => (m.category ? t(`money.cat.${m.category}`) : t(`money.kind.${m.kind}`))
  const route = (m: MoneyTransaction) => {
    if (m.fromAccount && m.toAccount) return `${accLabel(m.fromAccount, m.branchId)} → ${accLabel(m.toAccount, m.branchId)}`
    if (m.fromAccount) return `${t('money.from')}: ${accLabel(m.fromAccount, m.branchId)}`
    return `${t('money.to')}: ${accLabel(m.toAccount, m.branchId)}`
  }
  const sign = (m: MoneyTransaction) => (m.kind === 'transfer' ? 0 : m.fromAccount ? -1 : 1)

  const approve = (m: MoneyTransaction, s: 'approved' | 'rejected') =>
    confirmAlert({
      title: t(s === 'approved' ? 'money.approveTitle' : 'money.rejectTitle', { code: m.code }),
      rows: [
        [t('money.type'), catLabel(m)],
        [t('money.account'), route(m)],
        [t('common.amount'), tzs(m.amount)],
        [t('money.note'), m.note],
        [t('money.recordedBy'), L.user(m.recordedBy)?.name ?? ''],
      ],
      tone: s === 'approved' ? 'primary' : 'danger',
      confirmLabel: t(s === 'approved' ? 'money.approve' : 'money.reject'),
      action: () => decide(m.id, s),
      describeError: errorMessage,
    }).then((ok) => ok && toast.success(t(s === 'approved' ? 'money.approved' : 'money.rejected', { code: m.code })))

  const columns: Column<MoneyTransaction>[] = [
    {
      key: 'date',
      header: t('common.date'),
      render: (m) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{m.code}</p>
          <p className="text-xs text-slate-400">{fmtDate(m.date)}</p>
        </div>
      ),
      sortValue: (m) => m.date,
    },
    {
      key: 'kind',
      header: t('money.type'),
      render: (m) => {
        const k = KINDS.find((x) => x.key === m.kind)!
        return (
          <div>
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap', k.tint)}>
              <k.icon className="size-3" />
              {t(`money.kind.${m.kind}`)}
            </span>
            {m.category && <p className="mt-0.5 text-xs text-slate-500">{t(`money.cat.${m.category}`)}</p>}
          </div>
        )
      },
    },
    {
      key: 'note',
      header: t('money.note'),
      render: (m) => (
        <div className="max-w-72 min-w-40">
          <p className="text-slate-800">{m.note}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {[m.payee, m.reference].filter(Boolean).join(' · ')}
            {receiptBtn(m.receiptUrl, `${t('money.receipt')} · ${m.code}`)}
          </p>
        </div>
      ),
    },
    { key: 'route', header: t('money.account'), render: (m) => <span className="text-[13px] text-slate-700">{route(m)}</span>, hideBelow: 'md' },
    {
      key: 'amount',
      header: t('common.amount'),
      align: 'right',
      render: (m) => <span className={cn('tabular font-semibold whitespace-nowrap', sign(m) < 0 ? 'text-red-600' : sign(m) > 0 ? 'text-emerald-700' : 'text-slate-900')}>{num(m.amount)}</span>,
      sortValue: (m) => m.amount,
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (m) => (
        <div>
          <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', STATUS_TINT[m.status])}>{t(`money.status.${m.status}`)}</span>
          <p className="mt-0.5 text-[11px] text-slate-400">{L.user(m.recordedBy)?.name}</p>
        </div>
      ),
      hideBelow: 'sm',
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (m) => (
        <div className="flex justify-end gap-1.5 whitespace-nowrap">
          {isGM && m.status === 'pending' && (
            <>
              <Button size="sm" variant="success" icon={Check} onClick={() => approve(m, 'approved')}>
                {t('money.approve')}
              </Button>
              <Button size="sm" variant="outline" icon={X} title={t('money.reject')} aria-label={t('money.reject')} onClick={() => approve(m, 'rejected')} />
            </>
          )}
          {(isGM || (user.role === 'accountant' && m.recordedBy === user.id && m.status === 'pending')) && (
            <Button size="sm" variant="outline" icon={Trash2} title={t('money.delete')} aria-label={t('money.delete')} onClick={() => setDeleting(m)} />
          )}
        </div>
      ),
    },
  ]

  const where = branchId ? (L.branch(branchId)?.name ?? '') : t('common.allBranches')
  const b = rangeBounds(range)
  const period = b ? `${fmtDate(b[0])} – ${fmtDate(b[1])}` : t('common.all')
  const buildDoc = (): ReportDoc => ({
    file: `mafon-money-${isoDay(new Date())}`,
    title: t('money.title'),
    subtitle: `${where} · ${period}`,
    meta: [
      { label: t('report.branch'), value: where },
      { label: t('report.period'), value: period },
    ],
    summary: [
      { label: t('money.acc.bank'), value: tzs(bal('bank')) },
      { label: t('money.acc.mobile'), value: tzs(bal('mobile')) },
      { label: t('money.acc.safe'), value: tzs(bal('safe')) },
    ],
    sections: [
      {
        title: t('money.title'),
        tables: [
          {
            headers: [t('common.date'), t('money.code'), t('money.type'), t('money.note'), t('money.payee'), t('money.account'), t('common.branch'), t('common.status'), t('common.amount')],
            align: ['l', 'l', 'l', 'l', 'l', 'l', 'l', 'l', 'r'],
            rows: rows.map((m) => [fmtDate(m.date), m.code, catLabel(m), m.note, m.payee || '—', route(m), L.branch(m.branchId)?.name ?? '', t(`money.status.${m.status}`), m.amount]),
            empty: t('money.empty'),
          },
        ],
      },
    ],
  })

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('money.title')}
        subtitle={t('money.subtitle')}
        actions={
          <>
            <ExportMenu build={buildDoc} />
            {canRecord && (
              <Button icon={Plus} onClick={() => setOpen(true)}>
                {t('money.new')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatTile tone="blue" icon={Landmark} label={t('money.acc.bank')} value={tzs(bal('bank'))} foot={branchId ? t('money.branchShare') : t('money.companyAcc')} />
        <StatTile tone="violet" icon={Smartphone} label={t('money.acc.mobile')} value={tzs(bal('mobile'))} foot={branchId ? t('money.branchShare') : t('money.companyAcc')} />
        <StatTile tone="orange" icon={Vault} label={t('money.acc.safe')} value={tzs(bal('safe'))} foot={branchId ? where : t('money.allSafes')} />
        <StatTile tone="rose" icon={Clock} label={t('money.waiting')} value={num(waiting.length)} foot={t('money.waitingFoot', { amount: num(waiting.reduce((a, m) => a + m.amount, 0)) })} />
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
        <FilterSelect value={kind} onChange={setKind} active={kind !== 'all'}>
          <option value="all">{t('money.allKinds')}</option>
          {KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {t(`money.kind.${k.key}`)}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={status} onChange={setStatus} active={status !== 'all'}>
          <option value="all">{t('money.allStatus')}</option>
          {(['pending', 'approved', 'rejected'] as const).map((s) => (
            <option key={s} value={s}>
              {t(`money.status.${s}`)}
            </option>
          ))}
        </FilterSelect>
        <SearchBox value={q} onChange={setQ} placeholder={t('money.search')} />
      </div>

      <Panel tone="navy" icon={Landmark} title={t('money.title')} subtitle={`${where} · ${period}`}>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(m) => m.id}
          serial
          compact
          emptyTitle={t('money.empty')}
          footLabel={t('common.total')}
          foot={{ amount: <span className="tabular">{num(rows.filter((m) => m.status === 'approved').reduce((a, m) => a + sign(m) * m.amount, 0))}</span> }}
        />
        <p className="border-t border-line px-4 py-2.5 text-xs text-slate-500">{t('money.footNote')}</p>
      </Panel>

      {open && <MoneyForm onClose={() => setOpen(false)} />}
      {deleting && (
        <ReasonDialog
          title={t('money.deleteTitle', { code: deleting.code })}
          message={t('money.deleteMsg', { amount: num(deleting.amount), note: deleting.note })}
          confirmLabel={t('money.delete')}
          onClose={() => setDeleting(null)}
          onConfirm={async (reason) => {
            await remove(deleting.id, reason)
            toast.success(t('money.deleted', { code: deleting.code }))
            setDeleting(null)
          }}
        />
      )}
      {receiptViewer}
    </div>
  )
}

function MoneyForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const L = useLookups()
  const user = useCurrentUser()!
  const branches = useData((s) => s.branches)
  const addMoney = useData((s) => s.addMoney)
  const closings = useData((s) => s.closings)
  const remittances = useData((s) => s.remittances)
  const expenses = useData((s) => s.expenses)
  const money = useData((s) => s.money)
  const fileRef = useRef<HTMLInputElement>(null)
  // the company's bank and Lipa Namba balances right now (all branches)
  const [company, setCompany] = useState<LedgerData | null>(null)
  useEffect(() => {
    get<LedgerData>('/ledger').then(setCompany, () => undefined)
  }, [])
  const bankHave = company?.accounts.find((a) => a.account === 'bank')?.closing ?? 0
  const mobileHave = company?.accounts.find((a) => a.account === 'mobile')?.closing ?? 0
  const main = branches.find((b) => b.type === 'main') ?? branches[0]
  const [f, setF] = useState({
    kind: '' as MoneyKind | '',
    category: '',
    direction: 'out' as 'in' | 'out',
    from: '' as MoneyAccount | '',
    to: '' as MoneyAccount | '',
    branchId: main?.id ?? '',
    amount: '',
    date: isoDay(new Date()),
    payee: '',
    reference: '',
    note: '',
    file: null as File | null,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof f>) => {
    setF((x) => ({ ...x, ...patch }))
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))))
  }

  const kind = f.kind
  const usesFrom = kind === 'payment' || kind === 'transfer' || (kind === 'adjustment' && f.direction === 'out')
  const usesTo = kind === 'income' || kind === 'transfer' || (kind === 'adjustment' && f.direction === 'in')
  const from = usesFrom ? f.from : ''
  const to = usesTo ? f.to : ''
  const have = (a: MoneyAccount | '') => (a === 'bank' ? bankHave : a === 'mobile' ? mobileHave : a === 'safe' ? safeBalance(closings, remittances, expenses, f.branchId, undefined, money) : 0)
  const amount = Number(f.amount) || 0
  const cats = kind === 'payment' ? PAYMENT_CATS : kind === 'income' ? INCOME_CATS : []
  const accLabel = (a: string) => (a === 'safe' ? `${t('money.acc.safe')} · ${L.branch(f.branchId)?.name ?? ''}` : t(`money.acc.${a}`))
  const pending = kind ? needsApproval(kind, from) && user.role !== 'admin' : false

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!kind) e.kind = t('money.err.kind')
    if (cats.length && !f.category) e.category = t('money.err.category')
    if (usesFrom && !f.from) e.from = t('money.err.account')
    if (usesTo && !f.to) e.to = t('money.err.account')
    if (kind === 'transfer' && f.from && f.from === f.to) e.to = t('money.err.same')
    if (!(amount > 0)) e.amount = t('validation.positive')
    if (f.note.trim().length < 3) e.note = t('money.err.note')
    // the server checks the balance again when money actually leaves (at once, or on approval)
    if (!e.from && usesFrom && f.from && company && amount > have(f.from)) e.amount = t('money.err.short', { amount: num(Math.max(0, have(f.from))) })
    setErrors(e)
    if (Object.keys(e).length) return
    // today: the moment it is recorded; an earlier day: that day at the current time of day
    const now = new Date()
    const d = f.date === isoDay(now) ? now : new Date(f.date)
    if (d !== now) d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds())
    const receiptFile = f.file ? await fileToDataUrl(f.file) : null
    const ok = await confirmAlert({
      title: t('money.confirmTitle'),
      text: pending ? t('money.confirmPending') : t('money.confirmNow'),
      rows: [
        [t('money.type'), cats.length ? t(`money.cat.${f.category}`) : t(`money.kind.${kind}`)],
        ...(from ? ([[t('money.from'), accLabel(from)]] as [string, string][]) : []),
        ...(to ? ([[t('money.to'), accLabel(to)]] as [string, string][]) : []),
        [t('common.branch'), L.branch(f.branchId)?.name ?? ''],
        [t('common.amount'), tzs(amount)],
        [t('common.date'), fmtDate(d.toISOString())],
        ...(from ? ([[t('money.leftAfter'), tzs(have(from) - amount)]] as [string, string][]) : []),
      ],
      confirmLabel: t('money.save'),
      action: () =>
        addMoney({
          date: d.toISOString(),
          kind: kind as MoneyKind,
          category: cats.length ? f.category : '',
          amount,
          branchId: f.branchId,
          fromAccount: from,
          toAccount: to,
          payee: f.payee.trim(),
          reference: f.reference.trim(),
          note: f.note.trim(),
          receiptFile,
        }),
      describeError: errorMessage,
    })
    if (!ok) return
    toast.success(t(pending ? 'money.savedPending' : 'money.saved'))
    onClose()
  }

  const accountSelect = (key: 'from' | 'to') => (
    <Field label={t(key === 'from' ? 'money.from' : 'money.to')} required error={errors[key]}>
      <Select value={f[key]} onChange={(e) => set({ [key]: e.target.value as MoneyAccount } as Partial<typeof f>)} invalid={!!errors[key]}>
        <option value="">{t('money.pickAccount')}</option>
        {ACCOUNTS.map((a) => (
          <option key={a} value={a}>
            {accLabel(a)}
          </option>
        ))}
      </Select>
      {key === 'from' && f.from && <p className="mt-1 text-xs text-slate-500">{t('money.have', { amount: num(have(f.from)) })}</p>}
    </Field>
  )

  return (
    <Modal
      open
      centered
      size="lg"
      onClose={onClose}
      title={t('money.new')}
      subtitle={t('money.formSub')}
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
        <Field label={t('money.type')} required error={errors.kind} className="sm:col-span-2">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="radiogroup">
            {KINDS.map((k) => {
              const on = kind === k.key
              return (
                <button
                  key={k.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set({ kind: k.key, category: '', from: '', to: '' })}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 px-3 py-2.5 text-left transition',
                    on ? 'border-navy-600 bg-navy-50/60' : 'border-slate-200 hover:bg-slate-50',
                  )}
                >
                  <span className={cn('flex size-7 items-center justify-center rounded-lg', k.tint)}>
                    <k.icon className="size-4" />
                  </span>
                  <span className="text-sm font-semibold text-slate-900">{t(`money.kind.${k.key}`)}</span>
                  <span className="text-[11px] leading-snug text-slate-500">{t(`money.kindHint.${k.key}`)}</span>
                </button>
              )
            })}
          </div>
        </Field>

        {kind && (
          <>
            {cats.length > 0 && (
              <Field label={t(kind === 'payment' ? 'money.paidFor' : 'money.source')} required error={errors.category}>
                <Select value={f.category} onChange={(e) => set({ category: e.target.value })} invalid={!!errors.category}>
                  <option value="">{t('money.pick')}</option>
                  {cats.map((c) => (
                    <option key={c} value={c}>
                      {t(`money.cat.${c}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {kind === 'adjustment' && (
              <Field label={t('money.direction')} required>
                <Select value={f.direction} onChange={(e) => set({ direction: e.target.value as 'in' | 'out' })}>
                  <option value="in">{t('money.dirIn')}</option>
                  <option value="out">{t('money.dirOut')}</option>
                </Select>
              </Field>
            )}
            {usesFrom && accountSelect('from')}
            {usesTo && accountSelect('to')}
            <Field label={t('common.branch')} required hint={from === 'safe' || to === 'safe' ? t('money.branchSafeHint') : t('money.branchHint')}>
              <Select value={f.branchId} onChange={(e) => set({ branchId: e.target.value })}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('common.amount')} required error={errors.amount}>
              <AmountInput value={f.amount} onValueChange={(v) => set({ amount: v })} placeholder="0" suffix="TZS" invalid={!!errors.amount} className="tabular" />
            </Field>
            <Field label={t('common.date')} required>
              <Input type="date" value={f.date} max={isoDay(new Date())} onChange={(e) => set({ date: e.target.value })} />
            </Field>
            <Field label={t(kind === 'income' ? 'money.fromWho' : 'money.payee')}>
              <Input value={f.payee} maxLength={120} onChange={(e) => set({ payee: e.target.value })} placeholder={t(kind === 'income' ? 'money.fromWhoPh' : 'money.payeePh')} />
            </Field>
            <Field label={t('money.reference')}>
              <Input value={f.reference} maxLength={60} onChange={(e) => set({ reference: e.target.value })} placeholder={t('money.referencePh')} />
            </Field>
            <Field label={t('money.note')} required error={errors.note} className="sm:col-span-2">
              <Textarea value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('money.notePh')} className="min-h-[64px]" />
            </Field>
            <Field label={t('money.receipt')} hint={t('expenses.attachHint')} className="sm:col-span-2">
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null
                  if (file && file.size > 5 * 1024 * 1024) return toast.error(t('expenses.fileTooBig'))
                  set({ file })
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-left text-sm text-slate-600 hover:border-navy-300 hover:bg-navy-50/40"
              >
                <Paperclip className="size-4 text-navy-600" />
                <span className="flex-1 truncate">{f.file?.name || t('money.receipt')}</span>
                {f.file && <span className="text-xs font-medium text-emerald-600">{t('expenses.attached')}</span>}
              </button>
            </Field>
            {pending && <p className="rounded-lg bg-orange-50 px-3 py-2 text-[13px] text-orange-800 sm:col-span-2">{t('money.willWait')}</p>}
          </>
        )}
      </div>
    </Modal>
  )
}
