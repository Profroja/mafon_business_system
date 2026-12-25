import type { DailyClosing, DebtPayment, Expense, MoneyTransaction, Remittance, Sale } from '@/data/types'
import { useData } from '@/store/data'
import { isoDay, saleParts } from './utils'

/**
 * How the day's money splits, matching the paper books:
 *   Total takings − Matumizi − Bank − Lipa Namba = Cash on hand
 * Lipa Namba covers M-Pesa, Tigo Pesa and Airtel Money.
 * Only expenses paid from the day's takings count; office-paid bills (rent, salaries…) don't touch the till.
 */
export interface DayMoney {
  day: string
  total: number
  cash: number
  bank: number
  lipaNamba: number
  /** sold on credit (debt): counted in the total, but no money came in */
  credit: number
  /** debt paid by customers in this period: cash at the shop joins the cash on hand */
  debtCash: number
  debtBank: number
  debtMobile: number
  /** all debt payments in the period, whatever the method */
  debtPaid: number
  debtPayments: DebtPayment[]
  /** every approved expense of the day, whatever it was paid from */
  expenses: Expense[]
  /** expenses paid out of the day's cash (these lower the cash on hand) */
  expenseTotal: number
  /** expenses paid from the safe (these lower the safe, not the day's cash) */
  safeExpenseTotal: number
  cashOnHand: number
  sales: Sale[]
}

export function dayMoney(sales: Sale[], expenses: Expense[], day: string, branchId: string | null): DayMoney {
  return rangeMoney(sales, expenses, day, day, branchId)
}

/** The same split, added up over several days (from and to are inclusive yyyy-mm-dd) */
export function rangeMoney(sales: Sale[], expenses: Expense[], from: string, to: string, branchId: string | null, debts: DebtPayment[] = useData.getState().debts): DayMoney {
  const day = from
  const within = (iso: string) => {
    const d = isoDay(new Date(iso))
    return d >= from && d <= to
  }
  const daySales = sales.filter((s) => s.status === 'completed' && within(s.date) && (!branchId || s.branchId === branchId))
  const dayExp = expenses.filter((e) => e.status === 'approved' && within(e.date) && (!branchId || e.branchId === branchId))
  // a split sale counts each part under its own method
  const parts = daySales.flatMap((s) => saleParts(s))
  const by = (f: (m: string) => boolean) => parts.filter((p) => f(p.method)).reduce((a, p) => a + p.amount, 0)
  const total = daySales.reduce((a, s) => a + s.total, 0)
  const bank = by((m) => m === 'bank')
  const lipaNamba = by((m) => m === 'mpesa' || m === 'tigopesa' || m === 'airtel')
  const credit = by((m) => m === 'credit')
  const cash = total - bank - lipaNamba - credit
  const dayDebts = debts.filter((d) => within(d.date) && (!branchId || d.branchId === branchId))
  const paidBy = (m: DebtPayment['method']) => dayDebts.filter((d) => d.method === m).reduce((a, d) => a + d.amount, 0)
  const debtCash = paidBy('cash')
  // only expenses paid out of the day's cash lower the cash on hand; those paid from the safe lower the safe
  const expenseTotal = dayExp.filter((e) => e.paidFrom !== 'safe').reduce((a, e) => a + e.amount, 0)
  const safeExpenseTotal = dayExp.filter((e) => e.paidFrom === 'safe').reduce((a, e) => a + e.amount, 0)
  return {
    day,
    total,
    cash,
    bank,
    lipaNamba,
    credit,
    debtCash,
    debtBank: paidBy('bank'),
    debtMobile: paidBy('mobile'),
    debtPaid: dayDebts.reduce((a, d) => a + d.amount, 0),
    debtPayments: dayDebts,
    expenses: dayExp,
    expenseTotal,
    safeExpenseTotal,
    cashOnHand: total - credit - expenseTotal - bank - lipaNamba + debtCash,
    sales: daySales,
  }
}

/** Monday-to-Sunday week containing `ref`, shifted by `offset` weeks */
export function weekDays(offset = 0, ref = new Date()) {
  const d = new Date(ref)
  d.setHours(12, 0, 0, 0)
  const dow = (d.getDay() + 6) % 7 // Monday = 0
  d.setDate(d.getDate() - dow + offset * 7)
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d)
    x.setDate(d.getDate() + i)
    return isoDay(x)
  })
}

/** Every yyyy-mm-dd from `from` to `to`, inclusive */
export function daysBetween(from: string, to: string) {
  const out: string[] = []
  const d = new Date(`${from}T12:00:00`)
  while (isoDay(d) <= to && out.length < 1000) {
    out.push(isoDay(d))
    d.setDate(d.getDate() + 1)
  }
  return out
}

export function sumMoney(days: DayMoney[]) {
  return days.reduce(
    (a, d) => ({
      total: a.total + d.total,
      expenseTotal: a.expenseTotal + d.expenseTotal,
      safeExpenseTotal: a.safeExpenseTotal + d.safeExpenseTotal,
      bank: a.bank + d.bank,
      lipaNamba: a.lipaNamba + d.lipaNamba,
      credit: a.credit + d.credit,
      debtCash: a.debtCash + d.debtCash,
      debtPaid: a.debtPaid + d.debtCash + d.debtBank + d.debtMobile,
      cashOnHand: a.cashOnHand + d.cashOnHand,
    }),
    { total: 0, expenseTotal: 0, safeExpenseTotal: 0, bank: 0, lipaNamba: 0, credit: 0, debtCash: 0, debtPaid: 0, cashOnHand: 0 },
  )
}

/** Cash in a branch's safe (or all branches'): kept at closings, minus older cash-out records and approved expenses paid from the safe */
export function safeBalance(closings: DailyClosing[], remittances: Remittance[], expenses: Expense[], branchId: string | null, excludeExpense?: string, money: MoneyTransaction[] = []) {
  const mine = (id: string) => !branchId || id === branchId
  const kept = closings.filter((c) => mine(c.branchId)).reduce((a, c) => a + c.keptInSafe, 0)
  const out = remittances.filter((r) => mine(r.branchId)).reduce((a, r) => a + r.amount, 0)
  const spent = expenses.filter((e) => mine(e.branchId) && e.status === 'approved' && e.paidFrom === 'safe' && e.id !== excludeExpense).reduce((a, e) => a + e.amount, 0)
  // company money moved into or out of the safe by the accountant / General Manager
  const ok = money.filter((m) => mine(m.branchId) && m.status === 'approved')
  const moved = ok.filter((m) => m.toAccount === 'safe').reduce((a, m) => a + m.amount, 0) - ok.filter((m) => m.fromAccount === 'safe').reduce((a, m) => a + m.amount, 0)
  return kept - out - spent + moved
}
