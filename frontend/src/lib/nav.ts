import {
  ArrowLeftRight,
  BookCheck,
  BookOpen,
  Boxes,
  ChartColumn,
  HandCoins,
  Landmark,
  FileClock,
  LayoutDashboard,
  ReceiptText,
  Settings,
  ShoppingCart,
  Store,
  UserCog,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { NavKey } from '@/store/session'

export interface NavItem {
  key: NavKey
  path: string
  icon: LucideIcon
}

export const navGroups: { key: string; items: NavItem[] }[] = [
  { key: 'main', items: [{ key: 'dashboard', path: '/', icon: LayoutDashboard }] },
  {
    key: 'business',
    items: [
      { key: 'pos', path: '/pos', icon: ShoppingCart },
      { key: 'sales', path: '/sales', icon: ReceiptText },
      { key: 'workshop', path: '/workshop', icon: Wrench },
      { key: 'customers', path: '/customers', icon: Users },
    ],
  },
  {
    key: 'store',
    items: [
      { key: 'inventory', path: '/inventory', icon: Boxes },
      { key: 'transfers', path: '/transfers', icon: ArrowLeftRight },
    ],
  },
  {
    key: 'finance',
    items: [
      { key: 'closing', path: '/daily-closing', icon: BookCheck },
      { key: 'cashflow', path: '/cash-flow', icon: HandCoins },
      { key: 'expenses', path: '/expenses', icon: Wallet },
      { key: 'moneyTx', path: '/money', icon: Landmark },
      { key: 'debts', path: '/debts', icon: FileClock },
      { key: 'ledger', path: '/ledger', icon: BookOpen },
      { key: 'reports', path: '/reports', icon: ChartColumn },
    ],
  },
  {
    key: 'admin',
    items: [
      { key: 'branches', path: '/branches', icon: Store },
      { key: 'users', path: '/users', icon: UserCog },
      { key: 'settings', path: '/settings', icon: Settings },
    ],
  },
]
