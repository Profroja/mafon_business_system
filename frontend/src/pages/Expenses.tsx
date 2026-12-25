import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { Banknote, CalendarDays, Check, Clock, Paperclip, Pencil, Plus, Trash2, Vault, Wallet, X } from 'lucide-react'
import { Wallet as HdrWallet } from 'lucide-react'
import { confirmAlert, toast } from '@/lib/alert'
import { AmountInput, Button, Card, Field, Input, PageHeader, Select, Textarea, CardHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { ConfirmDialog, Modal } from '@/components/ui/overlays'
import { ExpenseStatusBadge, NoBranchesYet, PaidFromPill, expensePurpose, useLookups } from '@/components/domain'
import { errorMessage, toastError } from '@/lib/errors'
import { fileToDataUrl } from '@/lib/api'
import { useData } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange } from '@/lib/analytics'
import { dayMoney, safeBalance } from '@/lib/money'
import type { Expense } from '@/data/types'
import { cn, fmtDate, isoDay, num, tzs } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
import { EditLogPanel, ReasonDialog, ReasonField, reasonOk } from '@/components/EditLog'
import type { ReportDoc } from '@/lib/report'

export default function Expenses() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const all = useData((s) => s.expenses)
  const branches = useData((s) => s.branches)
  const setExpenseStatus = useData((s) => s.setExpenseStatus)

  const [q, setQ] = useState('')
  const [range, setRange] = useState<RangeValue>(defaultRange('30'))
  const [branch, setBranch] = useState('all')
  const [params] = useSearchParams()
  const [status, setStatus] = useState(params.get('status') === 'pending' ? 'pending' : 'all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Expense | null>(null)
  const editLogs = useData((s) => s.editLogs)
  const [pending, setPending] = useState<{ e: Expense; to: 'approved' | 'rejected' | 'deleted' } | null>(null)
  const removeExpense = useData((s) => s.removeExpense)
  const closings = useData((s) => s.closings)
  const canEdit = abilities.editRecords(user.role)
  const dayClosed = (e: Expense) => closings.some((c) => c.branchId === e.branchId && c.day === isoDay(new Date(e.date)))

  const scoped = useMemo(() => all.filter((e) => !scope || e.branchId === scope), [all, scope])
  const filtered = useMemo(() => {
    const bounds = rangeBounds(range)
    const s = q.trim().toLowerCase()
    return scoped.filter(
      (e) =>
        (!bounds || inRange(e.date, bounds)) &&
        (branch === 'all' || e.branchId === branch) &&
        (status === 'all' || e.status === status) &&
        (!s || e.code.toLowerCase().includes(s) || expensePurpose(e, t).toLowerCase().includes(s) || e.payee.toLowerCase().includes(s) || e.note.toLowerCase().includes(s)),
    )
  }, [scoped, range, branch, status, q]) // eslint-disable-line react-hooks/exhaustive-deps

  const sales = useData((s) => s.sales)
  const expenseLogs = useMemo(() => {
    const bounds = rangeBounds(range)
    return editLogs.filter((l) => l.kind === 'expense' && (!scope || l.branchId === scope) && (branch === 'all' || l.branchId === branch) && (!bounds || inRange(l.createdAt, bounds)))
  }, [editLogs, range, branch, scope])

  const remittances = useData((s) => s.remittances)
  const money = useData((s) => s.money)
  const kpi = useMemo(() => {
    // Cash the branch can spend: what is kept in the safe + today's cash sales − today's expenses.
    // Bank and Lipa Namba sales are not in the shop, so they do not count. Once today is closed, its cash is already in the safe.
    const today = isoDay(new Date())
    const m = dayMoney(sales, all, today, scope ?? null)
    let safe = 0
    let deposited = 0
    let cashSales = 0
    let debtCash = 0
    let spent = 0
    // today's non-cash sales (not in the shop, so not in the figure, but shown so the full sales add up)
    let bank = 0
    let lipa = 0
    for (const b of branches.filter((x) => !scope || x.id === scope)) {
      deposited += closings.filter((c) => c.branchId === b.id).reduce((a, c) => a + c.deposited, 0)
      safe += safeBalance(closings, remittances, all, b.id, undefined, money)
      if (closings.some((c) => c.branchId === b.id && c.day === today)) continue
      const bm = dayMoney(sales, all, today, b.id)
      cashSales += bm.cash
      debtCash += bm.debtCash
      spent += bm.expenseTotal
      bank += bm.bank
      lipa += bm.lipaNamba
    }
    const waiting = scoped.filter((e) => e.status === 'pending')
    return {
      safe,
      deposited,
      cashSales,
      debtCash,
      spent,
      bank,
      lipa,
      today: m.expenseTotal + m.safeExpenseTotal,
      remaining: safe + cashSales + debtCash - spent,
      pending: waiting.length,
      pendingAmount: waiting.reduce((a, e) => a + e.amount, 0),
    }
  }, [sales, all, scoped, scope, branches, closings, remittances])

  const canApprove = abilities.approve(user.role)
  const columns: Column<Expense>[] = [
    {
      key: 'code',
      header: t('expenses.code'),
      render: (e) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{e.code}</p>
          <p className="text-xs text-slate-400">{fmtDate(e.date)}</p>
        </div>
      ),
      sortValue: (e) => e.date,
    },
    {
      key: 'purpose',
      header: t('expenses.category'),
      render: (e) => (
        <div className="max-w-64">
          <p className="truncate text-slate-800" title={expensePurpose(e, t)}>
            {expensePurpose(e, t)}
          </p>
          <p className="text-xs text-slate-400">{L.user(e.recordedBy)?.name}</p>
        </div>
      ),
      sortValue: (e) => expensePurpose(e, t).toLowerCase(),
    },
    {
      key: 'payee',
      header: t('expenses.payee'),
      render: (e) => (
        <div className="max-w-56">
          <p className="truncate text-slate-800">{e.payee || <span className="text-slate-300">—</span>}</p>
          {e.note && <p className="truncate text-xs text-slate-400">{e.note}</p>}
        </div>
      ),
      hideBelow: 'md',
    },
    ...(!scope
      ? [{ key: 'branch', header: t('common.branch'), render: (e: Expense) => L.branch(e.branchId)?.name, sortValue: (e: Expense) => L.branch(e.branchId)?.name ?? '', hideBelow: 'lg' as const }]
      : []),
    { key: 'amount', header: t('common.amount'), render: (e) => <span className="font-semibold text-slate-900">{tzs(e.amount)}</span>, sortValue: (e) => e.amount, align: 'right' },
    { key: 'paidFrom', header: t('expenses.paidFromShort'), render: (e) => <PaidFromPill from={e.paidFrom} />, sortValue: (e) => e.paidFrom, hideBelow: 'sm' },
    {
      key: 'receipt',
      header: t('expenses.receipt'),
      render: (e) =>
        e.receiptUrl ? (
          <a
            href={e.receiptUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(ev) => ev.stopPropagation()}
            title={t('expenses.viewReceipt')}
            className="mx-auto grid size-7 place-items-center rounded-md text-navy-700 hover:bg-navy-50"
          >
            <Paperclip className="size-4" />
          </a>
        ) : (
          <span className="text-slate-300">—</span>
        ),
      align: 'center',
      hideBelow: 'lg',
    },
    { key: 'status', header: t('common.status'), render: (e) => <ExpenseStatusBadge status={e.status} />, sortValue: (e) => e.status },
    ...(canApprove || canEdit
      ? [
          {
            key: 'act',
            header: t('common.actions'),
            align: 'right' as const,
            render: (e: Expense) => (
              <div className="flex justify-end gap-1">
                {canApprove && e.status === 'pending' && (
                  <>
                    <button
                      onClick={() => setPending({ e, to: 'approved' })}
                      title={t('common.approve')}
                      className="grid size-8 cursor-pointer place-items-center rounded-lg text-emerald-600 hover:bg-emerald-50"
                    >
                      <Check className="size-4" />
                    </button>
                    <button
                      onClick={() => setPending({ e, to: 'rejected' })}
                      title={t('common.reject')}
                      className="grid size-8 cursor-pointer place-items-center rounded-lg text-red-500 hover:bg-red-50"
                    >
                      <X className="size-4" />
                    </button>
                  </>
                )}
                {canEdit && (
                  <button
                    onClick={() => setEditing(e)}
                    title={t('edits.edit')}
                    className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-navy-50 hover:text-navy-800"
                  >
                    <Pencil className="size-4" />
                  </button>
                )}
                {canEdit && (
                  <button
                    onClick={() => setPending({ e, to: 'deleted' })}
                    title={t('common.delete')}
                    className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ]

  if (!branches.length) return <NoBranchesYet />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('expenses.title')}
        subtitle={t('expenses.subtitle')}
        actions={
          canWrite(user, 'expenses') && (
            <Button icon={Plus} onClick={() => setFormOpen(true)}>
              {t('expenses.new')}
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label={t('expenses.remaining')}
          value={tzs(kpi.remaining)}
          icon={Wallet}
          accent="green"
          foot={
            <>
              <span className="block">{t('expenses.remainingSub', { safe: num(kpi.safe), cash: num(kpi.cashSales), debt: num(kpi.debtCash), exp: num(kpi.spent) })}</span>
              <span className="block">{t('expenses.notCash', { lipa: num(kpi.lipa), bank: num(kpi.bank) })}</span>
            </>
          }
        />
        <KpiCard label={t('expenses.safeBalance')} value={tzs(kpi.safe)} icon={Vault} accent="violet" foot={t('expenses.safeFoot', { amount: num(kpi.deposited) })} />
        <KpiCard label={t('expenses.today')} value={tzs(kpi.today)} icon={CalendarDays} accent="sky" />
        <KpiCard
          label={t('expenses.pendingTitle')}
          value={num(kpi.pending)}
          icon={Clock}
          accent="orange"
          foot={t('expenses.pendingFoot', { amount: tzs(kpi.pendingAmount) })}
          onClick={() => setStatus('pending')}
        />
      </div>

      <Card>
        <CardHeader tone="orange" icon={HdrWallet} title={t('expenses.history')} subtitle={t('reports.rowCount', { count: filtered.length })} />
        <Toolbar
          right={
            <ExportMenu
              size="sm"
              build={(): ReportDoc => {
                const bounds = rangeBounds(range)
                const period = bounds ? `${fmtDate(bounds[0])} – ${fmtDate(bounds[1])}` : t('common.all')
                const b = scope ?? (branch === 'all' ? null : branch)
                const where = b ? (L.branch(b)?.name ?? '') : t('common.allBranches')
                const sumOf = (st: string) => filtered.filter((e) => e.status === st).reduce((a, e) => a + e.amount, 0)
                const list = [...filtered].sort((x, y) => x.date.localeCompare(y.date))
                return {
                  file: `mafon-expenses-${isoDay(new Date())}`,
                  title: t('expenses.history'),
                  subtitle: `${where} · ${period}`,
                  meta: [
                    { label: t('report.branch'), value: where },
                    { label: t('report.period'), value: period },
                  ],
                  summary: [
                    { label: t('expenseStatus.approved'), value: tzs(sumOf('approved')) },
                    { label: t('expenseStatus.pending'), value: { v: tzs(sumOf('pending')), tone: sumOf('pending') ? 'orange' : undefined } },
                    { label: t('expenseStatus.rejected'), value: tzs(sumOf('rejected')) },
                    { label: t('reports.txCount'), value: filtered.length },
                  ],
                  sections: [
                    {
                      title: t('report.details'),
                      tables: [
                        {
                          headers: [
                            t('common.date'),
                            t('expenses.code'),
                            t('expenses.category'),
                            ...(b ? [] : [t('common.branch')]),
                            t('expenses.payee'),
                            t('expenses.recordedBy'),
                            t('common.status'),
                            t('common.amount'),
                          ],
                          align: ['l', 'l', 'l', ...(b ? [] : ['l' as const]), 'l', 'l', 'l', 'r'],
                          rows: list.map((e) => [
                            fmtDate(e.date),
                            e.code,
                            expensePurpose(e, t),
                            ...(b ? [] : [L.branch(e.branchId)?.name ?? '']),
                            e.payee || '—',
                            L.user(e.recordedBy)?.name ?? '',
                            e.status === 'approved' ? t(`expenseStatus.${e.status}`) : { v: t(`expenseStatus.${e.status}`), tone: e.status === 'rejected' ? ('red' as const) : ('orange' as const) },
                            e.status === 'approved' ? e.amount : { v: e.amount, tone: 'muted' as const },
                          ]),
                          foot: [t('expenseStatus.approved'), '', '', ...(b ? [] : ['']), '', '', '', sumOf('approved')],
                          empty: t('common.noResults'),
                        },
                      ],
                    },
                  ],
                }
              }}
            />
          }
        >
          <SearchBox value={q} onChange={setQ} placeholder={`${t('expenses.category')}, ${t('expenses.payee').toLowerCase()}…`} className="sm:w-56" />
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
          <FilterSelect value={status} onChange={setStatus}>
            <option value="all">{t('common.allStatuses')}</option>
            <option value="pending">{t('expenseStatus.pending')}</option>
            <option value="approved">{t('expenseStatus.approved')}</option>
            <option value="rejected">{t('expenseStatus.rejected')}</option>
          </FilterSelect>
        </Toolbar>
        <DataTable rows={filtered} columns={columns} rowKey={(e) => e.id} pageSize={10} />
      </Card>

      {user.role !== 'sales' && <EditLogPanel title={t('edits.logExpenses')} logs={expenseLogs} showBranch={!scope && branch === 'all'} />}

      <NewExpensesForm open={formOpen} onClose={() => setFormOpen(false)} />
      {editing && <ExpenseForm open expense={editing} closedDay={dayClosed(editing)} onClose={() => setEditing(null)} />}
      {pending?.to === 'deleted' && (
        <ReasonDialog
          title={t('expenses.deleteTitle', { code: pending.e.code })}
          message={t('edits.deleteExpenseText', { purpose: expensePurpose(pending.e, t), amount: tzs(pending.e.amount) })}
          note={dayClosed(pending.e) ? t('edits.closedDayNote') : undefined}
          confirmLabel={t('edits.delete')}
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            await removeExpense(pending.e.id, reason)
            toast.success(t('expenses.deleted', { code: pending.e.code }))
          }}
        />
      )}

      {pending && pending.to !== 'deleted' && (
        <ConfirmDialog
          open
          onClose={() => setPending(null)}
          tone={pending.to === 'approved' ? 'success' : 'danger'}
          title={t(pending.to === 'approved' ? 'expenses.approveTitle' : 'expenses.rejectTitle', { code: pending.e.code })}
          message={pending.to === 'approved' ? t('expenses.approveText', { amount: tzs(pending.e.amount) }) : t('expenses.rejectText')}
          confirmLabel={t(pending.to === 'approved' ? 'common.approve' : 'common.reject')}
          onConfirm={async () => {
            const { e, to } = pending
            if (to === 'deleted') return
            await setExpenseStatus(e.id, to)
            toast.success(t(to === 'approved' ? 'expenses.approved' : 'expenses.rejected', { code: e.code }))
          }}
        />
      )}
    </div>
  )
}

type PaidFrom = 'takings' | 'safe' | ''

function ExpenseForm({ open, onClose, expense, closedDay }: { open: boolean; onClose: () => void; expense?: Expense; closedDay?: boolean }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const addExpense = useData((s) => s.addExpense)
  const editExpense = useData((s) => s.editExpense)
  const fileRef = useRef<HTMLInputElement>(null)
  const canApprove = abilities.approve(user.role)
  const blank = () =>
    expense
      ? {
          purpose: expensePurpose(expense, t),
          amount: String(expense.amount),
          date: isoDay(new Date(expense.date)),
          branchId: expense.branchId,
          payee: expense.payee,
          note: expense.note,
          paidFrom: (expense.paidFrom === 'safe' ? 'safe' : 'takings') as PaidFrom,
          file: null as File | null,
          reason: '',
        }
      : {
          purpose: '',
          amount: '',
          date: isoDay(new Date()),
          branchId: scope ?? user.branchId ?? branches[0]?.id ?? '',
          payee: '',
          note: '',
          paidFrom: '' as PaidFrom,
          file: null as File | null,
          reason: '',
        }
  const [f, setF] = useState(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const allExpenses = useData((s) => s.expenses)
  const closings = useData((s) => s.closings)
  const remittances = useData((s) => s.remittances)
  const money = useData((s) => s.money)
  // what each source has right now for this branch (an expense being edited is left out, so its own amount is available again)
  const others = allExpenses.filter((e) => e.id !== expense?.id)
  const day = f.date || isoDay(new Date())
  const dayClosed = closings.some((c) => c.branchId === f.branchId && c.day === day)
  const dm = dayMoney(sales, others, day, f.branchId)
  const have = { takings: dayClosed ? 0 : dm.cash + dm.debtCash - dm.expenseTotal, safe: safeBalance(closings, remittances, others, f.branchId, undefined, money) }
  const amount = Number(f.amount) || 0

  const close = () => {
    setF(blank())
    setErrors({})
    onClose()
  }
  const submit = async () => {
    const e: Record<string, string> = {}
    if (f.purpose.trim().length < 2) e.purpose = t('validation.required')
    if (!(Number(f.amount) > 0)) e.amount = t('validation.positive')
    if (!f.date) e.date = t('validation.required')
    if (!f.paidFrom) e.paidFrom = t('expenses.paidFromRequired')
    else if (f.paidFrom === 'safe' && amount > have.safe) e.paidFrom = t('expenses.safeTooLittle', { amount: num(Math.max(have.safe, 0)) })
    if (expense && !reasonOk(f.reason)) e.reason = t('edits.reasonRequired')
    setErrors(e)
    if (Object.keys(e).length) return
    // keep the original time when the day did not change
    const d = expense && f.date === isoDay(new Date(expense.date)) ? new Date(expense.date) : new Date(f.date)
    if (!(expense && f.date === isoDay(new Date(expense.date)))) {
      const now = new Date()
      d.setHours(now.getHours(), now.getMinutes())
    }
    setBusy(true)
    try {
      if (expense) {
        await editExpense(expense.id, {
          date: d.toISOString(),
          purpose: f.purpose.trim().replace(/\s+/g, ' '),
          amount: Number(f.amount),
          payee: f.payee.trim(),
          note: f.note.trim(),
          paidFrom: f.paidFrom || undefined,
          ...(f.file ? { receiptFile: await fileToDataUrl(f.file) } : {}),
          reason: f.reason.trim(),
        })
        toast.success(t('edits.expenseSaved', { code: expense.code }))
        close()
        return
      }
      const receiptFile = f.file ? await fileToDataUrl(f.file) : null
      const safe = f.paidFrom === 'safe'
      const left = (safe ? have.safe : have.takings) - amount
      let code = ''
      setBusy(false)
      const ok = await confirmAlert({
        title: t('expenses.confirmTitle'),
        text: t(safe ? 'expenses.confirmSafe' : 'expenses.confirmCash', { amount: num(amount) }),
        rows: [
          [t('expenses.category'), f.purpose.trim()],
          [t('expenses.branch'), L.branch(f.branchId)?.name ?? ''],
          [t('expenses.date'), fmtDate(d.toISOString())],
          [t('expenses.amount'), tzs(amount)],
          [t('expenses.paidFrom'), t(safe ? 'expenses.fromSafe' : 'expenses.fromCash')],
          [t(safe ? 'expenses.safeLeft' : 'expenses.cashLeft'), tzs(left)],
          ...(canApprove ? [] : ([[t('common.status'), t('expenseStatus.pending')]] as [string, string][])),
        ],
        confirmLabel: t('expenses.confirmSave'),
        action: async () => {
          const exp = await addExpense({
            date: d.toISOString(),
            purpose: f.purpose.trim().replace(/\s+/g, ' '),
            amount,
            branchId: f.branchId,
            payee: f.payee.trim(),
            note: f.note.trim(),
            paidFrom: f.paidFrom as 'takings' | 'safe',
            receiptFile,
          })
          code = exp.code
        },
        describeError: errorMessage,
      })
      if (!ok) return
      toast.success(t(canApprove ? 'expenses.savedApprover' : 'expenses.saved', { code }))
      close()
    } catch (err) {
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={expense ? t('edits.editExpenseTitle', { code: expense.code }) : t('expenses.new')}
      subtitle={expense ? undefined : t(canApprove ? 'expenses.formSub' : 'expenses.formSubApproval')}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('expenses.category')} required error={errors.purpose} className="sm:col-span-2">
          <Input value={f.purpose} maxLength={160} autoFocus onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder={t('expenses.purposePh')} invalid={!!errors.purpose} />
        </Field>
        <Field label={t('expenses.amount')} required error={errors.amount}>
          <AmountInput value={f.amount} onValueChange={(v) => setF({ ...f, amount: v })} placeholder="0" suffix="TZS" invalid={!!errors.amount} className="tabular" />
        </Field>
        <Field label={t('expenses.date')} required error={errors.date}>
          <Input type="date" value={f.date} max={isoDay(new Date())} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label={t('expenses.branch')} required>
          <Select value={f.branchId} disabled={!!scope || !!expense} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('expenses.payee')} error={errors.payee}>
          <Input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} placeholder={t('expenses.payeePh')} invalid={!!errors.payee} />
        </Field>
        <Field label={t('expenses.paidFrom')} required error={errors.paidFrom} className="sm:col-span-2">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('expenses.paidFrom')}>
            {(
              [
                ['takings', Banknote, t('expenses.fromCash'), dayClosed ? t('expenses.dayClosedNoCash') : t('expenses.cashHave', { amount: num(have.takings) })],
                ['safe', Vault, t('expenses.fromSafe'), t('expenses.safeHave', { amount: num(have.safe) })],
              ] as const
            ).map(([key, Icon, label, hint]) => {
              const on = f.paidFrom === key
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setF({ ...f, paidFrom: key })
                    setErrors((x) => ({ ...x, paidFrom: '' }))
                  }}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left transition',
                    on
                      ? key === 'safe'
                        ? 'border-amber-500 bg-amber-50'
                        : 'border-emerald-500 bg-emerald-50'
                      : errors.paidFrom
                        ? 'border-red-300 hover:bg-slate-50'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', key === 'safe' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700')}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">{label}</span>
                    <span className={cn('block text-xs', key === 'safe' && amount > have.safe ? 'text-red-600' : 'text-slate-500')}>{hint}</span>
                  </span>
                  <span
                    className={cn(
                      'mt-1 size-4 shrink-0 rounded-full border-2',
                      on ? (key === 'safe' ? 'border-amber-500 bg-amber-500 ring-2 ring-white ring-inset' : 'border-emerald-500 bg-emerald-500 ring-2 ring-white ring-inset') : 'border-slate-300',
                    )}
                  />
                </button>
              )
            })}
          </div>
        </Field>
        <Field label={t('expenses.note')} className="sm:col-span-2">
          <Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('expenses.notePh')} className="min-h-[64px]" />
        </Field>
        <Field label={t('expenses.attach')} hint={t('expenses.attachHint')} className="sm:col-span-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null
              if (file && file.size > 5 * 1024 * 1024) return toast.error(t('expenses.fileTooBig'))
              setF({ ...f, file })
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-left text-sm text-slate-600 hover:border-navy-300 hover:bg-navy-50/40"
          >
            <Paperclip className="size-4 text-navy-600" />
            <span className="flex-1 truncate">{f.file?.name || t('expenses.attach')}</span>
            {f.file && <span className="text-xs font-medium text-emerald-600">{t('expenses.attached')}</span>}
          </button>
        </Field>
        {expense && (
          <div className="sm:col-span-2">
            {closedDay && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{t('edits.closedDayNote')}</p>}
            <ReasonField
              value={f.reason}
              onChange={(v) => {
                setF({ ...f, reason: v })
                setErrors((x) => ({ ...x, reason: '' }))
              }}
              error={errors.reason}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}

type Src = 'takings' | 'safe' | 'both' | ''
type ExpLine = { purpose: string; amount: string; cashPart: string; payee: string; from: Src; file: File | null }
const blankLine = (): ExpLine => ({ purpose: '', amount: '', cashPart: '', payee: '', from: '', file: null })

/** New expenses: several at once (the day's fuel, lunch, repairs...), each from the day's cash, the safe, or part from each */
function NewExpensesForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const addExpenses = useData((s) => s.addExpenses)
  const sales = useData((s) => s.sales)
  const allExpenses = useData((s) => s.expenses)
  const closings = useData((s) => s.closings)
  const remittances = useData((s) => s.remittances)
  const money = useData((s) => s.money)
  const L = useLookups()
  const canApprove = abilities.approve(user.role)
  const [date, setDate] = useState(isoDay(new Date()))
  const [branchId, setBranchId] = useState(scope ?? user.branchId ?? branches[0]?.id ?? '')
  const [lines, setLines] = useState<ExpLine[]>([blankLine()])
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const dayClosed = closings.some((c) => c.branchId === branchId && c.day === date)
  const dm = dayMoney(sales, allExpenses, date, branchId)
  const have = { takings: dayClosed ? 0 : dm.cash + dm.debtCash - dm.expenseTotal, safe: safeBalance(closings, remittances, allExpenses, branchId, undefined, money) }

  /** how much of a line comes from the day's cash and how much from the safe */
  const parts = (l: ExpLine) => {
    const amt = Number(l.amount) || 0
    if (l.from === 'takings') return { cash: amt, safe: 0 }
    if (l.from === 'safe') return { cash: 0, safe: amt }
    if (l.from === 'both') {
      const c = Math.min(Number(l.cashPart) || 0, amt)
      return { cash: c, safe: amt - c }
    }
    return { cash: 0, safe: 0 }
  }
  const useCash = lines.reduce((a, l) => a + parts(l).cash, 0)
  const useSafe = lines.reduce((a, l) => a + parts(l).safe, 0)
  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0)

  const set = (i: number, patch: Partial<ExpLine>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setErrors({})
  }
  const close = () => {
    setLines([blankLine()])
    setNote('')
    setErrors({})
    onClose()
  }

  const submit = async () => {
    const e: Record<string, string> = {}
    lines.forEach((l, i) => {
      if (l.purpose.trim().length < 2) e[`p${i}`] = t('validation.required')
      if (!(Number(l.amount) > 0)) e[`a${i}`] = t('validation.positive')
      if (!l.from) e[`f${i}`] = t('expenses.paidFromRequired')
      if (l.from === 'both') {
        const c = Number(l.cashPart) || 0
        if (!(c > 0 && c < (Number(l.amount) || 0))) e[`c${i}`] = t('expenses.splitInvalid')
      }
    })
    if (useSafe > have.safe) e.total = t('expenses.safeTooLittle', { amount: num(Math.max(have.safe, 0)) })
    setErrors(e)
    if (Object.keys(e).length) return
    const d = new Date(date)
    const now = new Date()
    d.setHours(now.getHours(), now.getMinutes())
    setBusy(true)
    try {
      const items: Parameters<typeof addExpenses>[0] = []
      for (const l of lines) {
        const receiptFile = l.file ? await fileToDataUrl(l.file) : null
        const base = { date: d.toISOString(), purpose: l.purpose.trim().replace(/\s+/g, ' '), branchId, payee: l.payee.trim(), note: note.trim(), receiptFile }
        const p = parts(l)
        if (p.cash) items.push({ ...base, amount: p.cash, paidFrom: 'takings' as const })
        if (p.safe) items.push({ ...base, amount: p.safe, paidFrom: 'safe' as const })
      }
      setBusy(false)
      let codes = ''
      const ok = await confirmAlert({
        title: t('expenses.confirmTitle'),
        text: t('expenses.confirmMany', { n: lines.length, total: num(total) }),
        rows: [
          [t('expenses.branch'), L.branch(branchId)?.name ?? ''],
          [t('expenses.date'), fmtDate(d.toISOString())],
          ...lines.map((l) => {
            const p = parts(l)
            const src = [p.cash ? `${t('expenses.fromCash')} ${num(p.cash)}` : '', p.safe ? `${t('expenses.fromSafe')} ${num(p.safe)}` : ''].filter(Boolean).join(' + ')
            return [l.purpose.trim(), src] as [string, string]
          }),
          [t('common.total'), tzs(total)],
          ...(useCash ? ([[t('expenses.cashLeft'), tzs(have.takings - useCash)]] as [string, string][]) : []),
          ...(useSafe ? ([[t('expenses.safeLeft'), tzs(have.safe - useSafe)]] as [string, string][]) : []),
          ...(canApprove ? [] : ([[t('common.status'), t('expenseStatus.pending')]] as [string, string][])),
        ],
        confirmLabel: t('expenses.confirmSave'),
        action: async () => {
          const list = await addExpenses(items)
          codes = list.map((x) => x.code).join(', ')
        },
        describeError: errorMessage,
      })
      if (!ok) return
      toast.success(t(canApprove ? 'expenses.savedApprover' : 'expenses.saved', { code: codes }))
      close()
    } catch (err) {
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={t('expenses.new')}
      subtitle={t(canApprove ? 'expenses.formSub' : 'expenses.formSubApproval')}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {lines.length > 1 ? t('expenses.saveN', { n: lines.length }) : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('expenses.date')} required>
          <Input type="date" value={date} max={isoDay(new Date())} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('expenses.branch')} required>
          <Select value={branchId} disabled={!!scope} onChange={(e) => setBranchId(e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-[12.5px]">
        <div className={cn('rounded-lg px-3 py-2', useCash > have.takings ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800')}>
          <Banknote className="mr-1 inline size-3.5" />
          {dayClosed ? t('expenses.dayClosedNoCash') : t('expenses.cashHave', { amount: num(have.takings) })}
          {useCash > 0 && <span className="block font-semibold">{t('expenses.using', { n: num(useCash) })}</span>}
        </div>
        <div className={cn('rounded-lg px-3 py-2', useSafe > have.safe ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800')}>
          <Vault className="mr-1 inline size-3.5" />
          {t('expenses.safeHave', { amount: num(have.safe) })}
          {useSafe > 0 && <span className="block font-semibold">{t('expenses.using', { n: num(useSafe) })}</span>}
        </div>
      </div>
      {errors.total && <p className="mt-2 text-[13px] text-red-600">{errors.total}</p>}

      <div className="mt-4 space-y-3">
        {lines.map((l, i) => {
          const p = parts(l)
          return (
            <div key={i} className="rounded-xl border border-line bg-slate-50/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{t('expenses.lineN', { n: i + 1 })}</span>
                {lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                    className="cursor-pointer rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('expenses.category')} required error={errors[`p${i}`]} className="sm:col-span-2">
                  <Input value={l.purpose} maxLength={160} onChange={(e) => set(i, { purpose: e.target.value })} placeholder={t('expenses.purposePh')} invalid={!!errors[`p${i}`]} />
                </Field>
                <Field label={t('expenses.amount')} required error={errors[`a${i}`]}>
                  <AmountInput value={l.amount} onValueChange={(v) => set(i, { amount: v })} placeholder="0" suffix="TZS" invalid={!!errors[`a${i}`]} className="tabular" />
                </Field>
                <Field label={t('expenses.payee')}>
                  <Input value={l.payee} onChange={(e) => set(i, { payee: e.target.value })} placeholder={t('expenses.payeePh')} />
                </Field>
                <Field label={t('expenses.paidFrom')} required error={errors[`f${i}`]} className="sm:col-span-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['takings', Banknote, t('expenses.fromCash')],
                        ['safe', Vault, t('expenses.fromSafe')],
                        ['both', Wallet, t('expenses.fromBoth')],
                      ] as const
                    ).map(([key, Icon, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => set(i, { from: key })}
                        className={cn(
                          'flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-[12.5px] font-medium transition',
                          l.from === key
                            ? 'border-navy-700 bg-navy-50 text-navy-900 ring-1 ring-navy-700'
                            : errors[`f${i}`]
                              ? 'border-red-300 bg-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                        )}
                      >
                        <Icon className="size-4 shrink-0" />
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>
                {l.from === 'both' && (
                  <Field label={t('expenses.cashPart')} error={errors[`c${i}`]} hint={Number(l.amount) > 0 ? t('expenses.safePart', { n: num(p.safe) }) : undefined} className="sm:col-span-2">
                    <AmountInput value={l.cashPart} onValueChange={(v) => set(i, { cashPart: v })} placeholder="0" suffix="TZS" invalid={!!errors[`c${i}`]} className="tabular" />
                  </Field>
                )}
                <Field label={t('expenses.attach')} className="sm:col-span-2">
                  <label className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-left text-[13px] text-slate-600 hover:border-navy-300">
                    <Paperclip className="size-4 text-navy-600" />
                    <span className="flex-1 truncate">{l.file?.name || t('expenses.attach')}</span>
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null
                        if (file && file.size > 5 * 1024 * 1024) return toast.error(t('expenses.fileTooBig'))
                        set(i, { file })
                      }}
                    />
                  </label>
                </Field>
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <Button variant="outline" size="sm" icon={Plus} onClick={() => setLines((ls) => [...ls, blankLine()])} disabled={lines.length >= 20}>
          {t('expenses.addAnother')}
        </Button>
        <span className="text-sm text-slate-600">
          {t('common.total')}: <b className="tabular text-slate-900">{tzs(total)}</b>
        </span>
      </div>
      <Field label={t('expenses.note')} className="mt-4">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('expenses.notePh')} className="min-h-[56px]" />
      </Field>
    </Modal>
  )
}
