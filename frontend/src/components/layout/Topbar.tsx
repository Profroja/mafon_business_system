import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeftRight,
  Bell,
  BookCheck,
  BookX,
  Boxes,
  Building2,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  KeyRound,
  Languages,
  LogOut,
  Menu,
  PackageX,
  ReceiptText,
  Search,
  TriangleAlert,
  Users,
  Wallet,
  Landmark,
  FileClock,
} from 'lucide-react'
import { useData } from '@/store/data'
import { companyWide, useCurrentUser, useSession } from '@/store/session'
import { StoreTypeTag } from '@/components/domain'
import { useNotifications, type AppNotification } from '@/lib/notifications'
import { cn, longToday, timeAgo, tzs } from '@/lib/utils'
import { Avatar } from '../ui/primitives'
import { RoleBadge } from '../domain'
import { PasswordModal } from './PasswordModal'

function useOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onOut()
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [ref, onOut])
}

function Popover({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  if (!open) return null
  return <div className={cn('animate-pop-in absolute top-full right-0 z-40 mt-2 rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]', className)}>{children}</div>
}

export function Topbar({ onMenu, onLogout }: { onMenu: () => void; onLogout: () => void }) {
  const { t, i18n } = useTranslation()
  const user = useCurrentUser()
  const branches = useData((s) => s.branches)
  const { branchFilter, setBranchFilter } = useSession()
  const [menu, setMenu] = useState<'branch' | 'notif' | 'user' | null>(null)
  const [pwOpen, setPwOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, () => setMenu(null))
  const toggle = (m: typeof menu) => setMenu((cur) => (cur === m ? null : m))

  const wide = companyWide(user?.role)
  const shownBranch = branches.find((b) => b.id === (wide ? branchFilter : user?.branchId))
  const branchLabel = wide && branchFilter === 'all' ? t('common.allBranches') : shownBranch?.name

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur-md">
      <div ref={ref} className="flex h-16 items-center gap-2 px-4 sm:gap-3 md:px-6">
        <button onClick={onMenu} className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Menu">
          <Menu className="size-5" />
        </button>

        <GlobalSearch />

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {/* Branch selector */}
          <div className="relative">
            <button
              onClick={() => wide && toggle('branch')}
              className={cn(
                'flex h-9 items-center gap-2 rounded-lg border border-line px-2.5 text-[13px] font-medium text-slate-700 sm:px-3',
                wide ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default bg-slate-50',
              )}
            >
              <Building2 className="size-4 text-navy-600" />
              <span className="hidden max-w-40 truncate md:inline">{branchLabel}</span>
              {shownBranch?.type === 'main' && (
                <span className="hidden sm:inline-flex">
                  <StoreTypeTag type="main" size="sm" />
                </span>
              )}
              {wide && <ChevronDown className="size-3.5 text-slate-400" />}
            </button>
            <Popover open={menu === 'branch'} className="w-64 p-1.5">
              {[{ id: 'all', name: t('common.allBranches') }, ...branches].map((b) => (
                <button
                  key={b.id}
                  onClick={() => {
                    setBranchFilter(b.id)
                    setMenu(null)
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] hover:bg-slate-50',
                    branchFilter === b.id ? 'font-semibold text-navy-900' : 'text-slate-700',
                  )}
                >
                  <span className="flex items-center gap-2">
                    {b.name}
                    {'type' in b && b.type === 'main' && <StoreTypeTag type="main" size="sm" />}
                  </span>
                  {branchFilter === b.id && <CheckCheck className="size-4 text-navy-700" />}
                </button>
              ))}
            </Popover>
          </div>

          <div className="hidden items-center gap-2 px-2 text-[13px] text-slate-500 xl:flex">
            <CalendarDays className="size-4" />
            <span className="first-letter:uppercase">{longToday()}</span>
          </div>

          <button
            onClick={() => i18n.changeLanguage(i18n.language === 'en' ? 'sw' : 'en')}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-100"
            title={t('common.changeLanguage')}
          >
            <Languages className="size-4" />
            {i18n.language === 'en' ? 'EN' : 'SW'}
          </button>

          {/* Notifications */}
          <div className="relative">
            <NotificationBell open={menu === 'notif'} onToggle={() => toggle('notif')} onClose={() => setMenu(null)} />
          </div>

          {/* User */}
          <div className="relative">
            <button onClick={() => toggle('user')} className="flex cursor-pointer items-center gap-2 rounded-lg p-1 hover:bg-slate-100 sm:pr-2">
              {user && <Avatar name={user.name} size="sm" />}
              <div className="hidden text-left leading-tight sm:block">
                <p className="text-[13px] font-semibold text-slate-800">{user?.name.split(' ')[0]}</p>
                <p className="text-[11px] text-slate-500">{user && t(`roles.${user.role}`)}</p>
              </div>
              <ChevronDown className="hidden size-3.5 text-slate-400 sm:block" />
            </button>
            <Popover open={menu === 'user'} className="w-64">
              {user && (
                <div className="flex items-center gap-3 border-b border-line p-4">
                  <Avatar name={user.name} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                    <div className="mt-1.5">
                      <RoleBadge role={user.role} />
                    </div>
                  </div>
                </div>
              )}
              <div className="p-1.5">
                <button
                  onClick={() => {
                    setMenu(null)
                    setPwOpen(true)
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-slate-700 hover:bg-slate-50"
                >
                  <KeyRound className="size-4 text-slate-400" />
                  {t('auth.changePassword')}
                </button>
                <button
                  onClick={() => {
                    setMenu(null)
                    onLogout()
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-red-600 hover:bg-red-50"
                >
                  <LogOut className="size-4" />
                  {t('auth.logout')}
                </button>
              </div>
            </Popover>
          </div>
        </div>
      </div>
      <PasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </header>
  )
}

const notifIcon = {
  out: PackageX,
  low: TriangleAlert,
  transfer: ArrowLeftRight,
  expense: Wallet,
  closing: BookCheck,
  unclosed: BookX,
  money: Landmark,
  closingRejected: BookX,
  credit: FileClock,
  overdue: FileClock,
  short: TriangleAlert,
}
const notifTint = {
  out: 'bg-red-50 text-red-600',
  low: 'bg-amber-50 text-amber-600',
  transfer: 'bg-sky-50 text-sky-600',
  expense: 'bg-violet-50 text-violet-600',
  closing: 'bg-emerald-50 text-emerald-600',
  unclosed: 'bg-red-50 text-red-600',
  money: 'bg-indigo-50 text-indigo-600',
  closingRejected: 'bg-red-50 text-red-600',
  credit: 'bg-amber-50 text-amber-700',
  overdue: 'bg-red-50 text-red-600',
  short: 'bg-amber-50 text-amber-700',
}

function NotificationBell({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const all = useNotifications()
  const { readNotifications, markRead } = useSession()
  const unread = all.filter((n) => !readNotifications.includes(n.id))
  const go = (n: AppNotification) => {
    markRead([n.id])
    onClose()
    navigate(n.link)
  }
  return (
    <>
      <button onClick={onToggle} className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label={t('notifications.title')}>
        <Bell className="size-[18px]" />
        {unread.length > 0 && (
          <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>
      <Popover open={open} className="w-[min(92vw,380px)]">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="text-sm font-semibold text-slate-900">{t('notifications.title')}</p>
          {unread.length > 0 && (
            <button onClick={() => markRead(all.map((n) => n.id))} className="cursor-pointer text-xs font-medium text-navy-700 hover:underline">
              {t('notifications.markAll')}
            </button>
          )}
        </div>
        <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
          {all.length === 0 && <li className="px-4 py-10 text-center text-sm text-slate-500">{t('notifications.empty')}</li>}
          {all.slice(0, 30).map((n) => {
            const Icon = notifIcon[n.kind]
            const isUnread = !readNotifications.includes(n.id)
            return (
              <li key={n.id}>
                <button onClick={() => go(n)} className={cn('flex w-full cursor-pointer gap-3 px-4 py-3 text-left hover:bg-slate-50', isUnread && 'bg-navy-50/30')}>
                  <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', notifTint[n.kind])}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-slate-800">{t(`notifications.${n.kind}Title`)}</span>
                    <span className="block text-xs leading-relaxed text-slate-500">{t(`notifications.${n.kind}Body`, n.params)}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-400">{timeAgo(n.at)}</span>
                  </span>
                  {isUnread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-navy-600" />}
                </button>
              </li>
            )
          })}
        </ul>
      </Popover>
    </>
  )
}

function GlobalSearch() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const products = useData((s) => s.products)
  const customers = useData((s) => s.customers)
  const sales = useData((s) => s.sales)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, () => setOpen(false))

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ref.current?.querySelector('input')?.focus()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 2) return null
    return {
      products: products.filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)).slice(0, 5),
      customers: customers.filter((c) => c.name.toLowerCase().includes(s) || c.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''))).slice(0, 4),
      sales: sales.filter((x) => x.receiptNo.toLowerCase().includes(s)).slice(0, 4),
    }
  }, [q, products, customers, sales])

  const go = (path: string) => {
    setOpen(false)
    setQ('')
    navigate(path)
  }
  const empty = results && !results.products.length && !results.customers.length && !results.sales.length

  return (
    <div ref={ref} className="relative w-full max-w-md min-w-0 flex-1">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        placeholder={t('search.placeholder')}
        className="h-9 w-full rounded-lg border border-transparent bg-slate-100/80 pr-3 pl-9 text-[13px] outline-none placeholder:text-slate-400 focus:border-navy-300 focus:bg-white focus:ring-4 focus:ring-navy-50 md:pr-14"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400 md:block">
        Ctrl K
      </kbd>
      {open && results && (
        <div className="animate-pop-in absolute top-full left-0 z-40 mt-2 w-[min(92vw,440px)] overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]">
          {empty && <p className="px-4 py-8 text-center text-sm text-slate-500">{t('search.none', { q })}</p>}
          {!!results.products.length && (
            <Group title={t('nav.inventory')}>
              {results.products.map((p) => (
                <Row key={p.id} icon={Boxes} onClick={() => go(`/inventory?q=${encodeURIComponent(p.name)}`)} title={p.name} meta={tzs(p.sellPrice)} />
              ))}
            </Group>
          )}
          {!!results.customers.length && (
            <Group title={t('nav.customers')}>
              {results.customers.map((c) => (
                <Row key={c.id} icon={Users} onClick={() => go(`/customers?q=${encodeURIComponent(c.name)}`)} title={c.name} meta={c.phone} />
              ))}
            </Group>
          )}
          {!!results.sales.length && (
            <Group title={t('nav.sales')}>
              {results.sales.map((x) => (
                <Row key={x.id} icon={ReceiptText} onClick={() => go(`/sales?q=${encodeURIComponent(x.receiptNo)}`)} title={x.receiptNo} meta={tzs(x.total)} />
              ))}
            </Group>
          )}
        </div>
      )}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-b border-line p-1.5 last:border-0">
      <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{title}</p>
      {children}
    </div>
  )
}
function Row({ icon: Icon, title, meta, onClick }: { icon: typeof Boxes; title: string; meta: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50">
      <Icon className="size-4 text-slate-400" />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{title}</span>
      <span className="text-xs text-slate-500">{meta}</span>
    </button>
  )
}
