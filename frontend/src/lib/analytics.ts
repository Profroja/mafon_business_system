import type { Expense, Sale } from '@/data/types'
import i18n from '@/i18n'
import { isoDay, startOfDay } from './utils'

export type Period = 'today' | 'week' | 'month' | 'year'

export function periodRange(p: Period, ref = new Date()): [Date, Date] {
  const end = new Date(ref)
  const start = startOfDay(ref)
  if (p === 'week') start.setDate(start.getDate() - 6)
  if (p === 'month') start.setDate(1)
  if (p === 'year') {
    start.setMonth(0, 1)
  }
  return [start, end]
}

/** Same-length window immediately before, for deltas */
export function previousRange(p: Period, ref = new Date()): [Date, Date] {
  const [s, e] = periodRange(p, ref)
  if (p === 'today') {
    const ps = new Date(s)
    ps.setDate(ps.getDate() - 1)
    const pe = new Date(e)
    pe.setDate(pe.getDate() - 1)
    return [ps, pe]
  }
  if (p === 'week') {
    const ps = new Date(s)
    ps.setDate(ps.getDate() - 7)
    const pe = new Date(e)
    pe.setDate(pe.getDate() - 7)
    return [ps, pe]
  }
  if (p === 'month') {
    const ps = new Date(s)
    ps.setMonth(ps.getMonth() - 1)
    const pe = new Date(e)
    pe.setMonth(pe.getMonth() - 1)
    return [ps, pe]
  }
  const ps = new Date(s)
  ps.setFullYear(ps.getFullYear() - 1)
  const pe = new Date(e)
  pe.setFullYear(pe.getFullYear() - 1)
  return [ps, pe]
}

export const inRange = (iso: string, [s, e]: [Date, Date]) => {
  const t = new Date(iso).getTime()
  return t >= s.getTime() && t <= e.getTime()
}

export const completed = (sales: Sale[]) => sales.filter((s) => s.status === 'completed')
export const sumSales = (sales: Sale[]) => sales.reduce((a, s) => a + s.total, 0)
export const sumExpenses = (ex: Expense[]) => ex.filter((e) => e.status === 'approved').reduce((a, e) => a + e.amount, 0)
export const pct = (cur: number, prev: number) => (prev === 0 ? 0 : ((cur - prev) / prev) * 100)

const loc = () => (i18n.language === 'en' ? 'en-GB' : 'sw-TZ')

/** Trend buckets for the chosen period */
export function salesTrend(sales: Sale[], p: Period) {
  const now = new Date()
  const done = completed(sales)
  if (p === 'today') {
    const today = isoDay(now)
    const hours = Array.from({ length: 11 }, (_, i) => i + 8)
    return hours.map((h) => ({
      label: `${String(h).padStart(2, '0')}:00`,
      value: done.filter((s) => isoDay(new Date(s.date)) === today && new Date(s.date).getHours() === h).reduce((a, s) => a + s.total, 0),
    }))
  }
  if (p === 'year') {
    return Array.from({ length: 12 }, (_, m) => {
      const d = new Date(now.getFullYear(), m, 1)
      return {
        label: d.toLocaleDateString(loc(), { month: 'short' }),
        value:
          m > now.getMonth()
            ? 0
            : done
                .filter((s) => {
                  const x = new Date(s.date)
                  return x.getFullYear() === now.getFullYear() && x.getMonth() === m
                })
                .reduce((a, s) => a + s.total, 0),
      }
    }).filter((_, m) => m <= now.getMonth())
  }
  const days = p === 'week' ? 7 : now.getDate()
  const byDay = new Map<string, number>()
  for (const s of done) {
    const k = isoDay(new Date(s.date))
    byDay.set(k, (byDay.get(k) ?? 0) + s.total)
  }
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(now)
    d.setDate(d.getDate() - (days - 1 - i))
    return {
      label: p === 'week' ? d.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric' }) : d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' }),
      value: byDay.get(isoDay(d)) ?? 0,
    }
  })
}

/** Last N months, sales vs expenses */
export function monthlySeries(sales: Sale[], expenses: Expense[], months = 6) {
  const now = new Date()
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1)
    const match = (iso: string) => {
      const x = new Date(iso)
      return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth()
    }
    return {
      label: d.toLocaleDateString(loc(), { month: 'short' }),
      sales: sumSales(completed(sales).filter((s) => match(s.date))),
      expenses: sumExpenses(expenses.filter((e) => match(e.date))),
    }
  })
}

export function topProducts(sales: Sale[], limit = 5) {
  const map = new Map<string, { qty: number; revenue: number }>()
  for (const s of completed(sales)) {
    for (const it of s.items) {
      const cur = map.get(it.productId) ?? { qty: 0, revenue: 0 }
      cur.qty += it.qty
      cur.revenue += it.qty * it.price
      map.set(it.productId, cur)
    }
  }
  return [...map.entries()]
    .map(([productId, v]) => ({ productId, ...v }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit)
}
