import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import i18n from '@/i18n'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const locale = () => (i18n.language === 'en' ? 'en-GB' : 'sw-TZ')

/** Full amount: "TZS 1,250,000" */
export function tzs(amount: number) {
  return `TZS ${Math.round(amount).toLocaleString('en-US')}`
}

/** Compact amount for tiles and axes: "TZS 12.4M" */
export function tzsCompact(amount: number) {
  return `TZS ${compact(amount)}`
}

export function compact(n: number) {
  const abs = Math.abs(n)
  const fmt = (v: number, s: string) => `${v.toFixed(v >= 100 ? 0 : 1).replace(/\.0$/, '')}${s}`
  if (abs >= 1e9) return fmt(n / 1e9, 'B')
  if (abs >= 1e6) return fmt(n / 1e6, 'M')
  if (abs >= 1e4) return fmt(n / 1e3, 'K')
  return Math.round(n).toLocaleString('en-US')
}

export function num(n: number) {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/** Quantity of a sold line: "2.55 × 30 m (76.5 m²)" when sold by measurement, otherwise the number */
export function qtyText(i: { qty: number; width?: number | null; length?: number | null; note?: string }) {
  if (i.note) return `${num(i.qty)} (${i.note})`
  return i.width ? `${num(i.width)} × ${num(i.length ?? 0)} m (${num(i.qty)} m²)` : num(i.qty)
}

export function fmtDate(d: string | Date, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }) {
  return new Date(d).toLocaleDateString(locale(), opts)
}

export function fmtDateTime(d: string | Date) {
  const date = new Date(d)
  return `${fmtDate(date)}, ${date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false })}`
}

export function fmtTime(d: string | Date) {
  return new Date(d).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function longToday() {
  return new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

/** Relative time like "dakika 5 zilizopita" / "5 minutes ago" */
export function timeAgo(d: string | Date) {
  const diff = (Date.now() - new Date(d).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(i18n.language === 'en' ? 'en' : 'sw', { numeric: 'auto' })
  if (diff < 60) return rtf.format(-Math.max(1, Math.round(diff)), 'second')
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute')
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour')
  return rtf.format(-Math.round(diff / 86400), 'day')
}

export function initials(name: string) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
}

export function uid(prefix = '') {
  return `${prefix}${Math.random().toString(36).slice(2, 9)}`
}

export function downloadCSV(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

export function isoDay(d: Date) {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

export function startOfDay(d = new Date()) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

/** selling price of a product at a branch: the branch's own price, or the default */
export function priceAt(p: { sellPrice: number; branchPrices?: Record<string, number> }, branchId?: string | null) {
  return (branchId && p.branchPrices?.[branchId]) || p.sellPrice
}

/** each way a sale was paid: one part, or several for a split payment */
export function saleParts(s: { paymentMethod: string; total: number; reference?: string; splits?: { method: string; amount: number; reference?: string }[] }) {
  return s.paymentMethod === 'split' && s.splits?.length
    ? s.splits.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference ?? '' }))
    : [{ method: s.paymentMethod, amount: s.total, reference: s.reference ?? '' }]
}
