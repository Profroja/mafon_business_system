import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useData } from './data'
import { get, post, setUnauthenticatedHandler } from '@/lib/api'
import type { NavKey, Role, User } from '@/data/types'

export type { NavKey }

interface SessionState {
  user: User | null
  /** 'checking' until we have asked the server whether a session exists */
  status: 'checking' | 'in' | 'out'
  /** Branch chosen in the top bar; 'all' only for company-wide roles */
  branchFilter: string
  readNotifications: string[]
  init: () => Promise<void>
  login: (username: string, password: string, remember: boolean) => Promise<User>
  logout: () => Promise<void>
  /** The server ended the session (expired, blocked): drop local state */
  expire: () => void
  setUser: (u: User) => void
  setBranchFilter: (id: string) => void
  markRead: (ids: string[]) => void
}

export const useSession = create<SessionState>()(
  persist(
    (set, getState) => ({
      user: null,
      status: 'checking',
      branchFilter: 'all',
      readNotifications: [],
      init: async () => {
        try {
          const user = await get<User>('/auth/me')
          await useData.getState().load()
          set({ user, status: 'in' })
        } catch {
          set({ user: null, status: 'out' })
        }
      },
      login: async (username, password, remember) => {
        const user = await post<User>('/auth/login', { username, password, remember })
        await useData.getState().load()
        set({ user, status: 'in', branchFilter: 'all' })
        return user
      },
      logout: async () => {
        try {
          await post('/auth/logout')
        } finally {
          getState().expire()
        }
      },
      expire: () => {
        useData.getState().reset()
        set({ user: null, status: 'out' })
      },
      setUser: (user) => set({ user }),
      setBranchFilter: (branchFilter) => set({ branchFilter }),
      markRead: (ids) => set((s) => ({ readNotifications: Array.from(new Set([...s.readNotifications, ...ids])).slice(-500) })),
    }),
    { name: 'mafon-session', partialize: (s) => ({ branchFilter: s.branchFilter, readNotifications: s.readNotifications }) },
  ),
)

setUnauthenticatedHandler(() => useSession.getState().expire())

export function useCurrentUser(): User | null {
  return useSession((s) => s.user)
}

/** Roles that see every branch and the main store */
export const companyWide = (r?: Role) => r === 'admin' || r === 'accountant' || r === 'auditor'

/** The branch the current screen is scoped to, or null for all branches. */
export function useScopeBranch(): string | null {
  const user = useCurrentUser()
  const filter = useSession((s) => s.branchFilter)
  const branches = useData((s) => s.branches)
  if (!user) return null
  if (!companyWide(user.role)) return user.branchId
  return filter === 'all' || !branches.some((b) => b.id === filter) ? null : filter
}

// Must match backend/apps/common/access.py
export const ALL_PAGES: NavKey[] = [
  'dashboard',
  'pos',
  'sales',
  'dailySales',
  'closing',
  'cashflow',
  'inventory',
  'transfers',
  'expenses',
  'moneyTx',
  'debts',
  'ledger',
  'customers',
  'branches',
  'reports',
  'users',
  'settings',
  'workshop',
]

/** The General Manager oversees: every page except the POS */
const ADMIN_PAGES: NavKey[] = ALL_PAGES.filter((p) => p !== 'pos')

export const roleAccess: Record<Role, NavKey[]> = {
  admin: ADMIN_PAGES,
  accountant: ['dashboard', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'transfers', 'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'branches', 'reports', 'workshop'],
  auditor: ['dashboard', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'transfers', 'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'branches', 'reports', 'workshop'],
  branch_manager: ['dashboard', 'pos', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'transfers', 'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'reports', 'workshop'],
  sales: ['dashboard', 'pos', 'sales', 'closing', 'inventory', 'expenses', 'debts', 'customers', 'workshop'],
  storekeeper: ['dashboard', 'inventory', 'transfers'],
}

const FINANCE_PAGES: NavKey[] = ['closing', 'cashflow', 'expenses']

/** Pages a user may open: their custom list if set, otherwise their role's defaults */
export function pagesFor(user: Pick<User, 'role' | 'permissions'> | null | undefined): NavKey[] {
  if (!user) return []
  if (user.role === 'admin') return ADMIN_PAGES
  return (user.permissions ?? roleAccess[user.role]).filter((p) => p !== 'users' && p !== 'settings')
}

export function can(user: Pick<User, 'role' | 'permissions'> | null | undefined, key: NavKey) {
  return pagesFor(user).includes(key)
}

/** May this user change records on a page? Auditor never; accountant only on finance pages. */
export function canWrite(user: Pick<User, 'role' | 'permissions'> | null | undefined, key: NavKey) {
  if (!user || !can(user, key) || user.role === 'auditor') return false
  return user.role !== 'accountant' || FINANCE_PAGES.includes(key)
}

/** The General Manager gave this user the page in their own permission list: they may do that page's work, whatever their role */
export function granted(user: Pick<User, 'role' | 'permissions'> | null | undefined, key: NavKey) {
  return !!user?.permissions && user.permissions.includes(key) && canWrite(user, key)
}

/** Fine-grained actions beyond page access */
export const abilities = {
  /** Auditor sees everything but changes nothing */
  write: (r?: Role) => !!r && r !== 'auditor',
  approve: (r?: Role) => r === 'admin' || r === 'branch_manager' || r === 'accountant',
  /** General Manager and Supervisors change or delete recorded sales and expenses (with a reason) */
  editRecords: (r?: Role) => r === 'admin' || r === 'branch_manager',
  /** Only the accountant reviews the daily closing; the General Manager only oversees */
  verifyClosing: (r?: Role) => r === 'accountant',
  submitClosing: (r?: Role) => r === 'branch_manager' || r === 'sales',
  manageProducts: (r?: Role) => r === 'admin' || r === 'storekeeper' || r === 'branch_manager',
  /** buying prices: General Manager, Accountant and Auditor only */
  seeCosts: (r?: Role) => r === 'admin' || r === 'accountant' || r === 'auditor',
  /** the storekeeper handles goods, not prices */
  seeSellPrices: (r?: Role) => r !== 'storekeeper',
  /** only the General Manager and the Accountant set prices */
  setPrices: (r?: Role) => r === 'admin' || r === 'accountant',
}
