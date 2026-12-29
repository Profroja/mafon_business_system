import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { RouteError } from './components/RouteError'
import { Loader2 } from 'lucide-react'
import { AppLayout, RequireAccess } from './components/layout/AppLayout'
import Login from './pages/Login'
import type { NavKey } from './store/session'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Ledger = lazy(() => import('./pages/Ledger'))
const MoneyTx = lazy(() => import('./pages/MoneyTx'))
const Debts = lazy(() => import('./pages/Debts'))
const Inventory = lazy(() => import('./pages/Inventory'))
const Pos = lazy(() => import('./pages/Pos'))
const SalesHistory = lazy(() => import('./pages/SalesHistory'))
const Transfers = lazy(() => import('./pages/Transfers'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Customers = lazy(() => import('./pages/Customers'))
const Branches = lazy(() => import('./pages/Branches'))
const BranchDetail = lazy(() => import('./pages/BranchDetail'))
const Reports = lazy(() => import('./pages/Reports'))
const Users = lazy(() => import('./pages/Users'))
const Settings = lazy(() => import('./pages/Settings'))
const DailyClosing = lazy(() => import('./pages/DailyClosing'))
const CashFlow = lazy(() => import('./pages/CashFlow'))
const Workshop = lazy(() => import('./pages/Workshop'))

const Loading = () => (
  <div className="grid h-64 place-items-center text-slate-400">
    <Loader2 className="size-6 animate-spin" />
  </div>
)
const page = (key: NavKey, el: ReactNode) => (
  <RequireAccess page={key}>
    <Suspense fallback={<Loading />}>{el}</Suspense>
  </RequireAccess>
)

const router = createBrowserRouter([
  { path: '/login', element: <Login />, errorElement: <RouteError /> },
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: page('dashboard', <Dashboard />) },
      { path: 'pos', element: page('pos', <Pos />) },
      { path: 'sales', element: page('sales', <SalesHistory />) },
      { path: 'workshop', element: page('workshop', <Workshop />) },
      { path: 'inventory', element: page('inventory', <Inventory />) },
      { path: 'transfers', element: page('transfers', <Transfers />) },
      { path: 'daily-sales', element: <Navigate to="/" replace /> },
      { path: 'daily-closing', element: page('closing', <DailyClosing />) },
      { path: 'cash-flow', element: page('cashflow', <CashFlow />) },
      { path: 'expenses', element: page('expenses', <Expenses />) },
      { path: 'ledger', element: page('ledger', <Ledger />) },
      { path: 'money', element: page('moneyTx', <MoneyTx />) },
      { path: 'debts', element: page('debts', <Debts />) },
      { path: 'customers', element: page('customers', <Customers />) },
      { path: 'branches', element: page('branches', <Branches />) },
      { path: 'branches/:id', element: page('branches', <BranchDetail />) },
      { path: 'reports', element: page('reports', <Reports />) },
      { path: 'users', element: page('users', <Users />) },
      { path: 'settings', element: page('settings', <Settings />) },
      { path: '*', element: page('dashboard', <Dashboard />) },
    ],
  },
])

export default function App() {
  return (
    <>
      <RouterProvider router={router} />
    </>
  )
}
