import type { Expense, Sale } from '@/data/types'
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
  expenses: Expense[]
  expenseTotal: number
  cashOnHand: number
  sales: Sale[]
}

export function dayMoney(sales: Sale[], expenses: Expense[], day: string, branchId: string | null): DayMoney {
  const daySales = sales.filter((s) => s.status === 'completed' && isoDay(new Date(s.date)) === day && (!branchId || s.branchId === branchId))
  const dayExp = expenses.filter((e) => e.status === 'approved' && isoDay(new Date(e.date)) === day && (!branchId || e.branchId === branchId))
  const by = (f: (s: Sale) => boolean) => daySales.filter(f).reduce((a, s) => a + s.total, 0)
  const total = by(() => true)
  const bank = by((s) => s.paymentMethod === 'bank')
  const lipaNamba = by((s) => s.paymentMethod === 'mpesa' || s.paymentMethod === 'tigopesa' || s.paymentMethod === 'airtel')
  const cash = total - bank - lipaNamba
  const expenseTotal = dayExp.reduce((a, e) => a + e.amount, 0)
  return {
    day,
    total,
    cash,
    bank,
    lipaNamba,
    expenses: dayExp,
    expenseTotal,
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

export function sumMoney(days: DayMoney[]) {
  return days.reduce(
    (a, d) => ({
      total: a.total + d.total,
      expenseTotal: a.expenseTotal + d.expenseTotal,
      bank: a.bank + d.bank,
      lipaNamba: a.lipaNamba + d.lipaNamba,
      cashOnHand: a.cashOnHand + d.cashOnHand,
    }),
    { total: 0, expenseTotal: 0, bank: 0, lipaNamba: 0, cashOnHand: 0 },
  )
}
