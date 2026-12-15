import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Banknote, ReceiptText, TrendingUp, Wallet } from 'lucide-react'
import { PageHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { NoBranchesYet, StoreTypeTag, useLookups } from '@/components/domain'
import { useData } from '@/store/data'
import { useCurrentUser, useScopeBranch } from '@/store/session'
import { inRange, periodRange, previousRange } from '@/lib/analytics'
import { dayMoney } from '@/lib/money'
import { isoDay, num, tzs, tzsCompact } from '@/lib/utils'
import CashFlow from './CashFlow'
import DailyClosing from './DailyClosing'
import { MoneyFlowCard } from './ManagerDashboard'

const pct = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : undefined)

/**
 * Managers' dashboard: today's four stat cards, then the day's money flow per branch, the weekly cash flow table and the daily closing table.
 * Each card opens the page behind it.
 */
export default function ManagerHome() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const branches = useData((s) => s.branches)

  const k = useMemo(() => {
    const done = sales.filter((s) => s.status === 'completed' && (!scope || s.branchId === scope))
    const sum = (r: [Date, Date]) => done.filter((s) => inRange(s.date, r)).reduce((a, s) => a + s.total, 0)
    const m = dayMoney(sales, expenses, isoDay(new Date()), scope ?? null)
    return { m, receipts: m.sales.length, yesterday: sum(previousRange('today')), month: sum(periodRange('month')), lastMonth: sum(previousRange('month')) }
  }, [sales, expenses, scope])

  if (!branches.length) return <NoBranchesYet />

  const branch = scope ? L.branch(scope) : undefined
  const remaining = k.m.total - k.m.expenseTotal

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboard.greeting', { name: user.name.split(' ')[0] })}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            {t('dashboard.statsSub')}
            <span className="font-medium text-slate-700">· {branch ? branch.name : t('common.allBranches')}</span>
            {branch && <StoreTypeTag type={branch.type} size="sm" />}
          </span>
        }
      />

      <section className="space-y-3">
        <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{t('dashboard.today')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <KpiCard
            label={t('dashboard.salesToday')}
            value={tzsCompact(k.m.total)}
            icon={ReceiptText}
            accent="navy"
            delta={pct(k.m.total, k.yesterday)}
            foot={t('dashboard.receiptsToday', { count: k.receipts })}
            onClick={() => nav('/daily-sales')}
          />
          <KpiCard label={t('expenses.today')} value={tzsCompact(k.m.expenseTotal)} icon={Wallet} accent="sky" foot={tzs(k.m.expenseTotal)} onClick={() => nav('/expenses')} />
          <KpiCard
            label={t('expenses.remaining')}
            value={tzsCompact(remaining)}
            icon={Banknote}
            accent="green"
            foot={t('dashboard.remainingSplit', { cash: num(k.m.cashOnHand), bank: num(k.m.bank), lipa: num(k.m.lipaNamba) })}
            onClick={() => nav('/cash-flow')}
          />
          <KpiCard
            label={t('dashboard.salesMonth')}
            value={tzsCompact(k.month)}
            icon={TrendingUp}
            accent="violet"
            delta={pct(k.month, k.lastMonth)}
            foot={tzs(k.month)}
            onClick={() => nav('/daily-sales')}
          />
        </div>
      </section>

      <MoneyFlowCard />
      <CashFlow embedded />
      <DailyClosing embedded />
    </div>
  )
}
