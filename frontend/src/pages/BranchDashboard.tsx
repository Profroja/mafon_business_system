import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SnTd, SnTh } from '@/components/ui/DataTable'
import { ChevronDown } from 'lucide-react'
import { Badge, Card, CardHeader, PageHeader } from '@/components/ui/primitives'
import { NoBranchesYet, StoreTypeTag, useLookups, expensePurpose } from '@/components/domain'
import { useData } from '@/store/data'
import { useCurrentUser, useScopeBranch } from '@/store/session'
import { dayMoney, weekDays, type DayMoney } from '@/lib/money'
import { cn, fmtDate, num, tzs } from '@/lib/utils'
import { ExportMenu } from '@/components/ExportMenu'
import { expensesTable, moneySummary, productsSoldTable } from '@/lib/moneyReports'
import { sumMoney } from '@/lib/money'
import type { ReportDoc } from '@/lib/report'
import { DateCell, WeekNav, footRow, headRow } from './ManagerDashboard'

/**
 * Branch manager dashboard: one detailed Daily Sales table for their own branch.
 * Each day shows how many sales, items sold, how the money came in, expenses, cash on hand
 * and whether the books were closed. Click a day to see the products sold and the expenses.
 */
export default function BranchDashboard() {
  const { t } = useTranslation()
  const user = useCurrentUser()!
  const scope = useScopeBranch()
  const L = useLookups()
  const sales = useData((s) => s.sales)
  const expenses = useData((s) => s.expenses)
  const closings = useData((s) => s.closings)
  const branchId = scope ?? user.branchId
  const branch = L.branch(branchId ?? '')
  const today = new Date().toLocaleDateString('en-CA')

  const [week, setWeek] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const days = weekDays(week)

  const rows = useMemo(
    () =>
      days.map((d) => {
        const m = dayMoney(sales, expenses, d, branchId ?? null)
        const items = m.sales.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0)
        const closing = closings.find((c) => c.branchId === branchId && c.day === d)
        return { m, items, closing }
      }),
    [days.join(), sales, expenses, closings, branchId], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const past = rows.filter((r) => r.m.day <= today)
  const sum = (f: (r: (typeof rows)[number]) => number) => past.reduce((a, r) => a + f(r), 0)

  if (!branch) return <NoBranchesYet />

  const buildDoc = (): ReportDoc => {
    const range = `${fmtDate(`${days[0]}T12:00:00`)} – ${fmtDate(`${days[6]}T12:00:00`)}`
    const ms = past.map((r) => r.m)
    const tot = sumMoney(ms)
    return {
      file: `mafon-daily-sales-${branch.name.replace(/\s+/g, '-').toLowerCase()}-${days[0]}`,
      title: t('report.weeklyTitle'),
      subtitle: `${branch.name} · ${range}`,
      meta: [
        { label: t('report.branch'), value: branch.name },
        { label: t('report.period'), value: range },
      ],
      summary: moneySummary(t, tot),
      sections: [
        {
          title: t('dashboard.dailySales'),
          tables: [
            {
              headers: [
                t('common.date'),
                t('dashboard.salesCount'),
                t('dashboard.itemsSold'),
                t('payment.cash'),
                t('cashflow.lipaNamba'),
                t('cashflow.bank'),
                t('money2.credit'),
                t('dashboard.totalSales'),
                t('money2.debtPaid'),
                t('nav.expenses'),
                t('closing.cashOnHand'),
                t('dashboard.books'),
              ],
              align: ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'l'],
              rows: past.map(({ m, items, closing }) => {
                const st = closing?.status ?? 'open'
                return [
                  fmtDate(`${m.day}T12:00:00`, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
                  m.sales.length,
                  items,
                  m.cash,
                  m.lipaNamba,
                  m.bank,
                  m.credit,
                  { v: m.total, bold: true },
                  m.debtPaid,
                  m.expenseTotal,
                  m.cashOnHand < 0 ? { v: m.cashOnHand, tone: 'red' } : m.cashOnHand,
                  st === 'open' ? { v: t(`closing.state.${st}`), tone: 'orange' } : t(`closing.state.${st}`),
                ]
              }),
              foot: [
                t('common.total'),
                sum((r) => r.m.sales.length),
                sum((r) => r.items),
                sum((r) => r.m.cash),
                tot.lipaNamba,
                tot.bank,
                tot.credit,
                tot.total,
                tot.debtPaid,
                tot.expenseTotal,
                tot.cashOnHand,
                '',
              ],
            },
          ],
        },
        {
          title: t('dashboard.productsSold'),
          tables: [
            productsSoldTable(
              t,
              L,
              ms.flatMap((m) => m.sales),
              false,
            ),
          ],
        },
        {
          title: t('nav.expenses'),
          tables: [
            expensesTable(
              t,
              L,
              ms.flatMap((m) => m.expenses),
              { withBranch: false, withDate: true },
            ),
          ],
        },
      ],
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.dailySales')}
        subtitle={
          <span className="inline-flex items-center gap-2">
            {t('dashboard.branchSub')} <span className="font-medium text-slate-700">{branch.name}</span>
            <StoreTypeTag type={branch.type} size="sm" />
          </span>
        }
        actions={<ExportMenu build={buildDoc} />}
      />

      <Card className="min-w-0">
        <CardHeader tone="blue" className="flex-wrap" title={t('dashboard.dailySales')} subtitle={t('dashboard.branchDailySub')} action={<WeekNav offset={week} onChange={setWeek} days={days} />} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={headRow}>
                <SnTh />
                <th className="w-6 py-2.5" />
                <th className="px-3 py-2.5">{t('common.date')}</th>
                <th className="px-3 py-2.5 text-right">{t('dashboard.salesCount')}</th>
                <th className="px-3 py-2.5 text-right">{t('dashboard.itemsSold')}</th>
                <th className="px-3 py-2.5 text-right">{t('payment.cash')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.lipaNamba')}</th>
                <th className="px-3 py-2.5 text-right">{t('cashflow.bank')}</th>
                <th className="px-3 py-2.5 text-right">{t('money2.credit')}</th>
                <th className="px-3 py-2.5 text-right">{t('dashboard.totalSales')}</th>
                <th className="px-3 py-2.5 text-right">{t('money2.debtPaid')}</th>
                <th className="px-3 py-2.5 text-right">{t('nav.expenses')}</th>
                <th className="px-3 py-2.5 text-right">{t('closing.cashOnHand')}</th>
                <th className="px-5 py-2.5">{t('dashboard.books')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ m, items, closing }, i) => {
                const future = m.day > today
                const isOpen = open === m.day
                const v = (n: number, cls = '') => (future ? '' : n ? <span className={cls}>{num(n)}</span> : <span className="text-slate-300">—</span>)
                return (
                  <Fragment key={m.day}>
                    <tr
                      onClick={() => !future && setOpen(isOpen ? null : m.day)}
                      className={cn(!future && 'cursor-pointer hover:bg-slate-50', m.day === today && 'bg-navy-50/40', isOpen && 'bg-slate-50')}
                    >
                      <SnTd n={i + 1} />
                      <td className="py-3 text-slate-400">{!future && <ChevronDown className={cn('size-4 transition', isOpen && 'rotate-180')} />}</td>
                      <DateCell day={m.day} future={future} />
                      <td className="tabular px-3 py-3 text-right text-slate-700">{v(m.sales.length)}</td>
                      <td className="tabular px-3 py-3 text-right text-slate-700">{v(items)}</td>
                      <td className="tabular px-3 py-3 text-right text-slate-700">{v(m.cash)}</td>
                      <td className="tabular px-3 py-3 text-right text-slate-700">{v(m.lipaNamba)}</td>
                      <td className="tabular px-3 py-3 text-right text-slate-700">{v(m.bank)}</td>
                      <td className="tabular px-3 py-3 text-right">{v(m.credit, 'text-amber-700')}</td>
                      <td className="tabular px-3 py-3 text-right font-semibold text-slate-900">{v(m.total)}</td>
                      <td className="tabular px-3 py-3 text-right">{v(m.debtPaid, 'text-emerald-700')}</td>
                      <td className="tabular px-3 py-3 text-right">{v(m.expenseTotal, 'text-red-600')}</td>
                      <td className="tabular px-3 py-3 text-right font-semibold text-navy-900">{future ? '' : num(m.cashOnHand)}</td>
                      <td className="px-5 py-3">{!future && <BooksBadge state={closing?.status ?? 'open'} />}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={14} className="px-5 pt-1 pb-4 sm:pl-16">
                          <DayDetails m={m} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
            <tfoot>
              <tr className={footRow}>
                <td colSpan={2} />
                <td className="px-3 py-3 uppercase">{t('common.total')}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.m.sales.length))}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.items))}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.m.cash))}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.m.lipaNamba))}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.m.bank))}</td>
                <td className="tabular px-3 py-3 text-right text-amber-700">{num(sum((r) => r.m.credit))}</td>
                <td className="tabular px-3 py-3 text-right">{num(sum((r) => r.m.total))}</td>
                <td className="tabular px-3 py-3 text-right text-emerald-700">{num(sum((r) => r.m.debtPaid))}</td>
                <td className="tabular px-3 py-3 text-right text-red-600">{num(sum((r) => r.m.expenseTotal))}</td>
                <td className="tabular px-3 py-3 text-right text-navy-900">{num(sum((r) => r.m.cashOnHand))}</td>
                <td className="hidden" />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t border-line bg-navy-50/50 px-5 py-3 text-xs text-slate-500">{t('dashboard.moneyRule')}</p>
      </Card>
    </div>
  )
}

function BooksBadge({ state }: { state: 'open' | 'submitted' | 'verified' | 'rejected' | 'resolved' }) {
  const { t } = useTranslation()
  const tone = state === 'verified' ? 'green' : state === 'submitted' ? 'navy' : state === 'rejected' ? 'red' : state === 'resolved' ? 'violet' : 'orange'
  return <Badge tone={tone}>{t(`closing.state.${state}`)}</Badge>
}

/** Products sold that day (grouped) and the expenses paid from the takings */
function DayDetails({ m }: { m: DayMoney }) {
  const { t } = useTranslation()
  const L = useLookups()
  const products = useMemo(() => {
    const map = new Map<string, { qty: number; amount: number }>()
    for (const s of m.sales)
      for (const i of s.items) {
        const cur = map.get(i.productId) ?? { qty: 0, amount: 0 }
        map.set(i.productId, { qty: cur.qty + i.qty, amount: cur.amount + i.qty * i.price })
      }
    return [...map.entries()].sort((a, b) => b[1].amount - a[1].amount)
  }, [m])
  const discounts = m.sales.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty * i.price, 0) - s.total, 0)

  return (
    <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <p className="border-b border-line px-4 py-2.5 text-[12px] font-semibold text-slate-700">{t('dashboard.productsSold')}</p>
        {products.length ? (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] font-semibold text-slate-700">
                <th className="w-10 py-2 pl-4">{t('table.serial')}</th>
                <th className="px-2 py-2">{t('stockIn.product')}</th>
                <th className="px-2 py-2 text-right">{t('common.qty')}</th>
                <th className="px-4 py-2 text-right">{t('closing.amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map(([id, x], i) => (
                <tr key={id}>
                  <td className="w-8 py-2 pl-4 text-slate-400">{i + 1}</td>
                  <td className="px-2 py-2 text-slate-800">{L.product(id)?.name}</td>
                  <td className="tabular px-2 py-2 text-right text-slate-600">{num(x.qty)}</td>
                  <td className="tabular px-4 py-2 text-right font-medium text-slate-900">{tzs(x.amount)}</td>
                </tr>
              ))}
              {discounts > 0 && (
                <tr>
                  <td />
                  <td className="px-2 py-2 text-slate-500">{t('sales.discount')}</td>
                  <td />
                  <td className="tabular px-4 py-2 text-right text-red-600">−{tzs(discounts)}</td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="px-4 py-5 text-[13px] text-slate-500">{t('dashboard.noSalesDay')}</p>
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <p className="border-b border-line px-4 py-2.5 text-[12px] font-semibold text-slate-700">{t('nav.expenses')}</p>
        {m.expenses.length ? (
          <ul className="divide-y divide-slate-100 text-[13px]">
            {m.expenses.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="text-slate-800">
                  {expensePurpose(e, t)}
                  {e.payee && <span className="text-slate-400"> · {e.payee}</span>}
                </span>
                <span className="tabular font-medium text-red-600">{tzs(e.amount)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-5 text-[13px] text-slate-500">{t('dashboard.noExpensesDay')}</p>
        )}
      </div>
    </div>
  )
}
