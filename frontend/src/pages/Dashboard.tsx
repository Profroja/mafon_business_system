import { can, useCurrentUser } from '@/store/session'
import ManagerHome from './ManagerHome'
import StoreDashboard from './StoreDashboard'
import SalesDashboard from './SalesDashboard'

/**
 * One dashboard per role:
 * managers (branch managers and anyone who can see Cash Flow) → stat cards; their tables are on the Daily Sales page;
 * store staff → their stock table; sales staff (and anyone else) → today's sales.
 */
export default function Dashboard() {
  const user = useCurrentUser()!
  if (user.role === 'branch_manager' || can(user, 'cashflow')) return <ManagerHome />
  if (user.role === 'storekeeper') return <StoreDashboard />
  return <SalesDashboard />
}
