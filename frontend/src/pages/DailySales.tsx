import { useCurrentUser } from '@/store/session'
import ManagerDashboard from './ManagerDashboard'
import BranchDashboard from './BranchDashboard'

/** The managers' tables: a branch manager sees their branch day by day; company-wide roles see every branch. */
export default function DailySales() {
  const user = useCurrentUser()!
  return user.role === 'branch_manager' ? <BranchDashboard /> : <ManagerDashboard />
}
