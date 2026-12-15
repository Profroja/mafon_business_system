import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Loader2, ShieldAlert } from 'lucide-react'
import { confirmAlert, toast } from '@/lib/alert'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { ConfirmDialog } from '../ui/overlays'
import { Button, EmptyState } from '../ui/primitives'
import { can, useCurrentUser, useSession, type NavKey } from '@/store/session'

export function AppLayout() {
  const { t } = useTranslation()
  const user = useCurrentUser()
  const status = useSession((s) => s.status)
  const logout = useSession((s) => s.logout)
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  useEffect(() => {
    if (needRefresh)
      void confirmAlert({ title: t('pwa.updateTitle'), text: t('pwa.updateText'), confirmLabel: t('pwa.reload') }).then((ok) => {
        if (ok) void updateServiceWorker(true)
      })
  }, [needRefresh, t, updateServiceWorker])

  if (status === 'checking') return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />

  return (
    <div className="min-h-full">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pl-[260px]">
        <Topbar onMenu={() => setMenuOpen(true)} onLogout={() => setConfirmLogout(true)} />
        <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
          <Outlet />
        </main>
      </div>
      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={async () => {
          await logout().catch(() => undefined)
          navigate('/login')
          toast.success(t('auth.loggedOut'))
        }}
        title={t('auth.logoutTitle')}
        message={t('auth.logoutText')}
        confirmLabel={t('auth.logout')}
        tone="danger"
      />
    </div>
  )
}

export function FullScreenLoader() {
  return (
    <div className="grid min-h-full place-items-center bg-canvas text-slate-400">
      <Loader2 className="size-7 animate-spin" />
    </div>
  )
}

/** Blocks a page the current role may not open */
export function RequireAccess({ page, children }: { page: NavKey; children: ReactNode }) {
  const { t } = useTranslation()
  const user = useCurrentUser()
  const navigate = useNavigate()
  if (!can(user, page))
    return (
      <div className="card">
        <EmptyState icon={ShieldAlert} title={t('access.deniedTitle')} text={t('access.deniedText')} action={<Button onClick={() => navigate('/')}>{t('access.backHome')}</Button>} />
      </div>
    )
  return <>{children}</>
}
