/** Downloadable money reports shared by the dashboard, Daily Sales and Daily Closing pages. */
import type { TFunction } from 'i18next'
import type { useLookups } from '@/components/domain'
import { expensePurpose } from '@/components/domain'
import type { Expense, Sale } from '@/data/types'
import { sumMoney, type DayMoney } from './money'
import type { Cell, ReportDoc, ReportTable } from './report'
import { fmtDate, tzs } from './utils'

type Lookups = ReturnType<typeof useLookups>

const longDay = (d: string) => fmtDate(`${d}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const red = (n: number): Cell => (n < 0 ? { v: n, tone: 'red' } : n)

/** Products sold, one line per product (and branch when there are several) */
export function productsSoldTable(t: TFunction, L: Lookups, sales: Sale[], withBranch: boolean): ReportTable {
  const map = new Map<string, { b: string; p: string; qty: number; amount: number }>()
  for (const s of sales)
    for (const i of s.items) {
      const k = `${withBranch ? s.branchId : ''}|${i.productId}`
      const cur = map.get(k) ?? { b: s.branchId, p: i.productId, qty: 0, amount: 0 }
      cur.qty += i.qty
      cur.amount += i.qty * i.price
      map.set(k, cur)
    }
  const lines = [...map.values()].sort((a, b) => (withBranch ? (L.branch(a.b)?.name ?? '').localeCompare(L.branch(b.b)?.name ?? '') : 0) || b.amount - a.amount)
  const discount = sales.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty * i.price, 0) - s.total, 0)
  const rows: Cell[][] = lines.map((x) => [...(withBranch ? [L.branch(x.b)?.name ?? ''] : []), L.product(x.p)?.name ?? '', x.qty, x.qty ? Math.round(x.amount / x.qty) : 0, x.amount])
  if (discount > 0) rows.push([...(withBranch ? [''] : []), t('closing.discount'), '', '', { v: -discount, tone: 'red' }])
  return {
    headers: [...(withBranch ? [t('common.branch')] : []), t('closing.particular'), t('closing.qty'), t('closing.unitPrice'), t('closing.amount')],
    align: [...(withBranch ? ['l' as const] : []), 'l', 'r', 'r', 'r'],
    rows,
    foot: [...(withBranch ? [''] : []), t('closing.totalSales'), lines.reduce((a, x) => a + x.qty, 0), '', sales.reduce((a, s) => a + s.total, 0)],
    empty: t('closing.noSales'),
  }
}

/** Expenses paid, one line each */
export function expensesTable(t: TFunction, L: Lookups, expenses: Expense[], opts: { withBranch: boolean; withDate: boolean }): ReportTable {
  const list = [...expenses].sort((a, b) => a.date.localeCompare(b.date))
  return {
    headers: [
      ...(opts.withDate ? [t('common.date')] : []),
      t('expenses.code'),
      t('closing.purpose'),
      ...(opts.withBranch ? [t('common.branch')] : []),
      t('expenses.payee'),
      t('expenses.paidFrom'),
      t('closing.amount'),
    ],
    align: [...(opts.withDate ? ['l' as const] : []), 'l', 'l', ...(opts.withBranch ? ['l' as const] : []), 'l', 'l', 'r'],
    rows: list.map((e) => [
      ...(opts.withDate ? [fmtDate(e.date)] : []),
      e.code,
      expensePurpose(e, t),
      ...(opts.withBranch ? [L.branch(e.branchId)?.name ?? ''] : []),
      e.payee || '—',
      e.paidFrom === 'safe' ? { v: t('expenses.fromSafe'), tone: 'orange' as const } : t('expenses.fromCash'),
      e.amount,
    ]),
    foot: [...(opts.withDate ? [''] : []), '', t('closing.totalExpenses'), ...(opts.withBranch ? [''] : []), '', '', list.reduce((a, e) => a + e.amount, 0)],
    empty: t('closing.noExpenses'),
  }
}

export function moneySummary(t: TFunction, m: Pick<DayMoney, 'total' | 'expenseTotal' | 'bank' | 'lipaNamba' | 'cashOnHand'>) {
  return [
    { label: t('cashflow.takings'), value: tzs(m.total) },
    { label: t('nav.expenses'), value: tzs(m.expenseTotal) },
    { label: t('closing.totalRemaining'), value: tzs(m.total - m.expenseTotal) },
    { label: t('cashflow.bank'), value: tzs(m.bank) },
    { label: t('cashflow.lipaNamba'), value: tzs(m.lipaNamba) },
    { label: t('closing.cashOnHand'), value: { v: tzs(m.cashOnHand), tone: m.cashOnHand < 0 ? ('red' as const) : ('green' as const) } },
  ]
}

/** One day's money for every branch shown, with what was sold and what was paid out */
/** where the cash went when the days were closed: kept in the safe, taken to the bank */
type SafeRow = { kept: number; deposited: number }

export function dailyMoneyDoc(t: TFunction, L: Lookups, day: string, where: string, rows: { name: string; m: DayMoney; safe?: SafeRow }[], toDay?: string, firstHeader?: string): ReportDoc {
  const withSafe = rows.some((r) => r.safe)
  const st = rows.reduce((a, r) => ({ kept: a.kept + (r.safe?.kept ?? 0), deposited: a.deposited + (r.safe?.deposited ?? 0) }), { kept: 0, deposited: 0 })
  const total = sumMoney(rows.map((r) => r.m))
  const many = rows.length > 1
  const span = toDay && toDay !== day
  const when = span ? `${longDay(day)} – ${longDay(toDay)}` : longDay(day)
  return {
    file: span ? `mafon-money-report-${day}_${toDay}` : `mafon-daily-report-${day}`,
    title: t('report.dailyTitle'),
    subtitle: `${where} · ${when}`,
    meta: [
      { label: t('report.branch'), value: where },
      { label: span ? t('report.period') : t('report.day'), value: when },
    ],
    summary: moneySummary(t, total),
    sections: [
      {
        title: t('cashflow.title'),
        tables: [
          {
            headers: [
              firstHeader ?? t('common.branch'),
              t('report.receipts'),
              t('cashflow.takings'),
              t('nav.expenses'),
              t('cashflow.bank'),
              t('cashflow.lipaNamba'),
              t('closing.cashOnHand'),
              ...(withSafe ? [t('closing.keptInSafe'), t('closing.deposited')] : []),
            ],
            align: ['l', 'r', 'r', 'r', 'r', 'r', 'r', ...(withSafe ? (['r', 'r'] as const) : [])],
            rows: rows.map(({ name, m, safe }) => [
              name,
              m.sales.length,
              m.total,
              m.expenseTotal,
              m.bank,
              m.lipaNamba,
              red(m.cashOnHand),
              ...(withSafe ? [red(safe?.kept ?? 0), safe?.deposited ?? 0] : []),
            ]),
            foot: [
              many ? t('dashboard.overall') : t('common.total'),
              rows.reduce((a, r) => a + r.m.sales.length, 0),
              total.total,
              total.expenseTotal,
              total.bank,
              total.lipaNamba,
              red(total.cashOnHand),
              ...(withSafe ? [red(st.kept), st.deposited] : []),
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
            rows.flatMap((r) => r.m.sales),
            many,
          ),
        ],
      },
      {
        title: t('nav.expenses'),
        tables: [
          expensesTable(
            t,
            L,
            rows.flatMap((r) => r.m.expenses),
            { withBranch: many, withDate: false },
          ),
        ],
      },
    ],
  }
}

/** Day-by-day money for a run of days (one branch or all together) */
export function weekMoneyTable(t: TFunction, days: DayMoney[]): ReportTable {
  const tot = sumMoney(days)
  return {
    headers: [t('common.date'), t('report.day'), t('report.receipts'), t('cashflow.takings'), t('nav.expenses'), t('cashflow.bank'), t('cashflow.lipaNamba'), t('closing.cashOnHand')],
    align: ['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r'],
    rows: days.map((m) => [
      fmtDate(`${m.day}T12:00:00`, { day: '2-digit', month: '2-digit', year: 'numeric' }),
      fmtDate(`${m.day}T12:00:00`, { weekday: 'long' }),
      m.sales.length,
      m.total,
      m.expenseTotal,
      m.bank,
      m.lipaNamba,
      red(m.cashOnHand),
    ]),
    foot: [t('common.total'), '', days.reduce((a, m) => a + m.sales.length, 0), tot.total, tot.expenseTotal, tot.bank, tot.lipaNamba, red(tot.cashOnHand)],
  }
}
