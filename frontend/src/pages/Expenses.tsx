import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { CalendarDays, Check, Clock, Paperclip, Plus, Trash2, Wallet, X } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { DateRangeFilter, defaultRange, rangeBounds, type RangeValue } from '@/components/ui/DateRange'
import { ConfirmDialog, Modal } from '@/components/ui/overlays'
import { ExpenseStatusBadge, NoBranchesYet, expensePurpose, useLookups } from '@/components/domain'
import { toastError } from '@/lib/errors'
import { fileToDataUrl } from '@/lib/api'
import { useData } from '@/store/data'
import { abilities, canWrite, useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange } from '@/lib/analytics'
import { dayMoney } from '@/lib/money'
import type { Expense } from '@/data/types'
import { fmtDate, isoDay, num, tzs, tzsCompact } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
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
  const [pending, setPending] = useState<{ e: Expense; to: 'approved' | 'rejected' | 'deleted' } | null>(null)
  const removeExpense = useData((s) => s.removeExpense)
  const closings = useData((s) => s.closings)
  const canDelete = abilities.deleteExpense(user.role)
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
  const kpi = useMemo(() => {
    // Today's money: sales − approved expenses = what remains (cash, bank and Lipa Namba together)
    const m = dayMoney(sales, all, isoDay(new Date()), scope ?? null)
    const waiting = scoped.filter((e) => e.status === 'pending')
    return { sales: m.total, today: m.expenseTotal, remaining: m.total - m.expenseTotal, pending: waiting.length, pendingAmount: waiting.reduce((a, e) => a + e.amount, 0) }
  }, [sales, all, scoped, scope])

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
    ...(canApprove || canDelete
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
                {canDelete && !dayClosed(e) && (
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <KpiCard label={t('expenses.remaining')} value={tzsCompact(kpi.remaining)} icon={Wallet} accent="green" foot={t('expenses.remainingSub', { sales: num(kpi.sales), exp: num(kpi.today) })} />
        <KpiCard label={t('expenses.today')} value={tzsCompact(kpi.today)} icon={CalendarDays} accent="sky" foot={tzs(kpi.today)} />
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
          <h3 className="mr-2 text-[15px] font-semibold text-slate-900">{t('expenses.history')}</h3>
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

      <ExpenseForm open={formOpen} onClose={() => setFormOpen(false)} />

      {pending && (
        <ConfirmDialog
          open
          onClose={() => setPending(null)}
          tone={pending.to === 'approved' ? 'success' : 'danger'}
          title={t({ approved: 'expenses.approveTitle', rejected: 'expenses.rejectTitle', deleted: 'expenses.deleteTitle' }[pending.to], { code: pending.e.code })}
          message={
            pending.to === 'approved'
              ? t('expenses.approveText', { amount: tzs(pending.e.amount) })
              : pending.to === 'deleted'
                ? t('expenses.deleteText', { purpose: expensePurpose(pending.e, t), amount: tzs(pending.e.amount) })
                : t('expenses.rejectText')
          }
          confirmLabel={t({ approved: 'common.approve', rejected: 'common.reject', deleted: 'common.delete' }[pending.to])}
          onConfirm={async () => {
            const { e, to } = pending
            if (to === 'deleted') await removeExpense(e.id)
            else await setExpenseStatus(e.id, to)
            toast.success(t({ approved: 'expenses.approved', rejected: 'expenses.rejected', deleted: 'expenses.deleted' }[to], { code: e.code }))
          }}
        />
      )}
    </div>
  )
}

function ExpenseForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const branches = useData((s) => s.branches)
  const addExpense = useData((s) => s.addExpense)
  const fileRef = useRef<HTMLInputElement>(null)
  const canApprove = abilities.approve(user.role)
  const blank = () => ({ purpose: '', amount: '', date: isoDay(new Date()), branchId: scope ?? user.branchId ?? branches[0]?.id ?? '', payee: '', note: '', file: null as File | null })
  const [f, setF] = useState(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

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
    setErrors(e)
    if (Object.keys(e).length) return
    const d = new Date(f.date)
    const now = new Date()
    d.setHours(now.getHours(), now.getMinutes())
    setBusy(true)
    try {
      const exp = await addExpense({
        date: d.toISOString(),
        purpose: f.purpose.trim().replace(/\s+/g, ' '),
        amount: Number(f.amount),
        branchId: f.branchId,
        payee: f.payee.trim(),
        note: f.note.trim(),
        receiptFile: f.file ? await fileToDataUrl(f.file) : null,
      })
      toast.success(t(canApprove ? 'expenses.savedApprover' : 'expenses.saved', { code: exp.code }))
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
      title={t('expenses.new')}
      subtitle={t(canApprove ? 'expenses.formSub' : 'expenses.formSubApproval')}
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
          <Input type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0" suffix="TZS" invalid={!!errors.amount} className="tabular" />
        </Field>
        <Field label={t('expenses.date')} required error={errors.date}>
          <Input type="date" value={f.date} max={isoDay(new Date())} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label={t('expenses.branch')} required>
          <Select value={f.branchId} disabled={!!scope} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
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
      </div>
    </Modal>
  )
}
