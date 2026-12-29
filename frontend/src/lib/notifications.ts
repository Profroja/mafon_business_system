import { useMemo } from 'react'
import { useData, branchMin } from '@/store/data'
import { abilities, companyWide, useCurrentUser, useScopeBranch } from '@/store/session'
import { isoDay } from './utils'

export interface AppNotification {
  id: string
  kind: 'out' | 'low' | 'transfer' | 'expense' | 'closing' | 'unclosed' | 'money' | 'closingRejected' | 'credit' | 'overdue' | 'short'
  productId?: string
  branchId: string
  refId?: string
  at: string
  link: string
  /** values for the translated message */
  params: Record<string, string | number>
}

export function useNotifications(): AppNotification[] {
  const user = useCurrentUser()
  const scope = useScopeBranch()
  const stock = useData((s) => s.stock)
  const products = useData((s) => s.products)
  const branches = useData((s) => s.branches)
  const transfers = useData((s) => s.transfers)
  const expenses = useData((s) => s.expenses)
  const settings = useData((s) => s.settings)
  const closings = useData((s) => s.closings)
  const sales = useData((s) => s.sales)
  const money = useData((s) => s.money)

  return useMemo(() => {
    if (!user) return []
    const list: AppNotification[] = []
    const bname = (id: string) => branches.find((b) => b.id === id)?.name ?? ''
    const today = new Date()
    today.setHours(7, 30, 0, 0)
    for (const s of stock) {
      if (scope && s.branchId !== scope) continue
      const p = products.find((x) => x.id === s.productId)
      if (!p) continue
      const min = branchMin(p, s.branchId) * (settings.lowStockThresholdPct / 100)
      if (s.qty === 0 && settings.outOfStockAlerts)
        list.push({
          id: `out-${p.id}-${s.branchId}`,
          kind: 'out',
          productId: p.id,
          branchId: s.branchId,
          at: today.toISOString(),
          link: `/inventory?q=${encodeURIComponent(p.name)}`,
          params: { product: p.name, branch: bname(s.branchId) },
        })
      else if (s.qty > 0 && s.qty <= min && settings.lowStockAlerts)
        list.push({
          id: `low-${p.id}-${s.branchId}`,
          kind: 'low',
          productId: p.id,
          branchId: s.branchId,
          at: today.toISOString(),
          link: `/inventory?q=${encodeURIComponent(p.name)}`,
          params: { product: p.name, branch: bname(s.branchId), qty: s.qty },
        })
    }
    if (abilities.approve(user.role) || user.role === 'storekeeper') {
      for (const t of transfers) {
        // signed transfers: an approved one waits for the sending store to release the goods
        const toRelease = t.status === 'approved' && settings.transferSignatures && (!scope || t.fromBranchId === scope)
        if (t.status !== 'pending' && !toRelease) continue
        if (scope && t.fromBranchId !== scope && t.toBranchId !== scope) continue
        list.push({
          id: `trf-${t.id}`,
          kind: 'transfer',
          branchId: t.toBranchId,
          refId: t.id,
          at: t.date,
          link: '/transfers',
          params: { code: t.code, from: bname(t.fromBranchId), to: bname(t.toBranchId) },
        })
      }
    }
    if (user.role === 'admin') {
      // transfers that arrived with less than was sent, in the last 14 days
      const since = Date.now() - 14 * 864e5
      for (const t of transfers) {
        if (!t.short) continue
        const at = t.history.find((h) => h.status === 'received')?.at ?? t.date
        if (new Date(at).getTime() < since) continue
        list.push({ id: `short-${t.id}`, kind: 'short', branchId: t.toBranchId, refId: t.id, at, link: '/transfers', params: { code: t.code, to: bname(t.toBranchId), note: t.receiveNote ?? '' } })
      }
    }
    if (abilities.approve(user.role)) {
      for (const e of expenses) {
        if (e.status !== 'pending') continue
        if (scope && e.branchId !== scope) continue
        list.push({
          id: `exp-${e.id}`,
          kind: 'expense',
          branchId: e.branchId,
          refId: e.id,
          at: e.date,
          link: '/expenses',
          params: { code: e.code, branch: bname(e.branchId), amount: e.amount.toLocaleString('en-US') },
        })
      }
    }
    if (user.role === 'admin') {
      for (const m of money) {
        if (m.status !== 'pending' || (scope && m.branchId !== scope)) continue
        list.push({
          id: `money-${m.id}`,
          kind: 'money',
          branchId: m.branchId,
          refId: m.id,
          at: m.date,
          link: '/money',
          params: { code: m.code, amount: m.amount.toLocaleString('en-US'), note: m.note },
        })
      }
    }
    if (user.role === 'admin') {
      for (const c of closings) {
        if (c.status !== 'rejected' || (scope && c.branchId !== scope)) continue
        list.push({
          id: `clr-${c.id}`,
          kind: 'closingRejected',
          branchId: c.branchId,
          refId: c.id,
          at: c.rejectedAt ?? c.submittedAt,
          link: '/daily-closing',
          params: { branch: bname(c.branchId), day: c.day, reason: c.rejectReason },
        })
      }
    }
    // credit sales waiting for this user's approval, and debts past their due date
    for (const s2 of sales) {
      if (s2.paymentMethod !== 'credit' || (scope && s2.branchId !== scope)) continue
      if ((s2.status === 'credit_acc' && user.role === 'accountant') || (s2.status === 'credit_gm' && user.role === 'admin'))
        list.push({
          id: `cr-${s2.id}-${s2.status}`,
          kind: 'credit',
          branchId: s2.branchId,
          refId: s2.id,
          at: s2.date,
          link: '/debts',
          params: { receipt: s2.receiptNo, amount: s2.total.toLocaleString('en-US'), branch: bname(s2.branchId) },
        })
      const owed = s2.total - (s2.paid ?? 0)
      if (s2.status === 'completed' && owed > 0 && s2.dueDate && s2.dueDate < isoDay(new Date()) && user.role !== 'storekeeper')
        list.push({
          id: `od-${s2.id}`,
          kind: 'overdue',
          branchId: s2.branchId,
          refId: s2.id,
          at: `${s2.dueDate}T12:00:00`,
          link: '/debts',
          params: { receipt: s2.receiptNo, amount: owed.toLocaleString('en-US'), day: s2.dueDate },
        })
    }
    if (abilities.verifyClosing(user.role) || user.role === 'auditor' || user.role === 'admin') {
      for (const c of closings) {
        if (c.status !== 'submitted' || (scope && c.branchId !== scope)) continue
        if (user.role === 'admin' && !c.autoClosed) continue // the manager only confirms days the system closed
        if (abilities.verifyClosing(user.role) && c.autoClosed) continue // those skip the accountant
        list.push({ id: `cl-${c.id}`, kind: 'closing', branchId: c.branchId, refId: c.id, at: c.submittedAt, link: '/daily-closing', params: { branch: bname(c.branchId), day: c.day } })
      }
    }
    if (companyWide(user.role) || user.role === 'branch_manager') {
      const y = new Date()
      y.setDate(y.getDate() - 1)
      if (y.getDay() !== 0) {
        const yd = isoDay(y)
        for (const b of branches) {
          if (scope && b.id !== scope) continue
          const busy =
            sales.some((s) => s.branchId === b.id && s.status === 'completed' && isoDay(new Date(s.date)) === yd) || expenses.some((e) => e.branchId === b.id && isoDay(new Date(e.date)) === yd)
          if (busy && !closings.some((c) => c.branchId === b.id && c.day === yd))
            list.push({ id: `uncl-${b.id}-${yd}`, kind: 'unclosed', branchId: b.id, at: new Date().toISOString(), link: '/daily-closing', params: { branch: b.name, day: yd } })
        }
      }
    }
    const rank = { short: 1, credit: 1, overdue: 2, closingRejected: 0, unclosed: 0, money: 1, out: 2, closing: 3, transfer: 4, expense: 5, low: 6 }
    return list.sort((a, b) => rank[a.kind] - rank[b.kind] || b.at.localeCompare(a.at))
  }, [user, scope, stock, products, branches, transfers, expenses, settings, closings, money, sales])
}
