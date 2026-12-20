import type { DailyClosing, Expense, MoneyTransaction, Remittance, Sale } from '@/data/types'
import { isoDay } from './utils'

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
export function rangeMoney(sales: Sale[], expenses: Expense[], from: string, to: string, branchId: string | null): DayMoney {
  const day = from
  const within = (iso: string) => {
    const d = isoDay(new Date(iso))
    return d >= from && d <= to
  }
  const daySales = sales.filter((s) => s.status === 'completed' && within(s.date) && (!branchId || s.branchId === branchId))
  const dayExp = expenses.filter((e) => e.status === 'approved' && within(e.date) && (!branchId || e.branchId === branchId))
  const by = (f: (s: Sale) => boolean) => daySales.filter(f).reduce((a, s) => a + s.total, 0)
  const total = by(() => true)
  const bank = by((s) => s.paymentMethod === 'bank')
  const lipaNamba = by((s) => s.paymentMethod === 'mpesa' || s.paymentMethod === 'tigopesa' || s.paymentMethod === 'airtel')
  const cash = total - bank - lipaNamba
  // only expenses paid out of the day's cash lower the cash on hand; those paid from the safe lower the safe
  const expenseTotal = dayExp.filter((e) => e.paidFrom !== 'safe').reduce((a, e) => a + e.amount, 0)
  const safeExpenseTotal = dayExp.filter((e) => e.paidFrom === 'safe').reduce((a, e) => a + e.amount, 0)
  return {
    day,
    total,
    cash,
    bank,
    lipaNamba,
    expenses: dayExp,
    expenseTotal,
    safeExpenseTotal,
    cashOnHand: total - expenseTotal - bank - lipaNamba,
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
      cashOnHand: a.cashOnHand + d.cashOnHand,
    }),
    { total: 0, expenseTotal: 0, safeExpenseTotal: 0, bank: 0, lipaNamba: 0, cashOnHand: 0 },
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
