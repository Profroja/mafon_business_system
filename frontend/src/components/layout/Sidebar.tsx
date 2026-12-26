import { brandParts, useBrand } from '@/lib/brand'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { navGroups } from '@/lib/nav'
import { can, useCurrentUser } from '@/store/session'
import { useData } from '@/store/data'
import { cn } from '@/lib/utils'

export function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  const b = brandParts(useBrand((s) => s.name))
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 64 64" className="size-9 shrink-0" aria-hidden>
        <rect width="64" height="64" rx="14" fill={light ? '#ffffff' : '#0b1f3a'} fillOpacity={light ? 0.08 : 1} />
        <text x="32" y="44" textAnchor="middle" fontSize="34" fontWeight="800" fill="#fff" fontFamily="inherit">
          {b.initial}
        </text>
        <rect x="16" y="50" width="32" height="3" rx="1.5" fill="#f59e0b" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <p className={cn('text-[15px] font-bold tracking-wide', light ? 'text-white' : 'text-navy-900')}>{b.main}</p>
          <p className={cn('text-[10.5px] font-medium tracking-[0.18em]', light ? 'text-navy-300' : 'text-slate-500')}>{b.rest}</p>
        </div>
      )}
    </div>
  )
}

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useCurrentUser()
  const items = navGroups.flatMap((g) => g.items).filter((i) => can(user, i.key))
  // Clicking a menu link always fetches fresh data from the server (also when that page is already open)
  const go = () => {
    onClose()
    void useData.getState().load()
  }

  const content = (
    <div className="flex h-full flex-col bg-navy-900 text-navy-100">
      <div className="flex h-16 items-center justify-between px-5">
        <Logo light />
        <button onClick={onClose} className="grid size-8 cursor-pointer place-items-center rounded-lg text-navy-300 hover:bg-white/10 lg:hidden">
          <X className="size-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 [scrollbar-color:rgba(255,255,255,0.15)_transparent]">
        <ul className="space-y-1">
          {items.map((i) => (
            <li key={i.key}>
              <NavLink
                to={i.path}
                end={i.path === '/' || i.path === '/pos'}
                onClick={go}
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors',
                    isActive ? 'bg-white/[0.09] text-white' : 'text-navy-200 hover:bg-white/[0.05] hover:text-white',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <span className="absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-amber-400" />}
                    <i.icon className={cn('size-[18px]', isActive ? 'text-amber-300' : 'text-navy-300 group-hover:text-navy-100')} strokeWidth={1.9} />
                    {t(`nav.${i.key}`)}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] lg:block">{content}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-slate-900/50" onClick={onClose} />
          <aside className="absolute inset-y-0 left-0 w-[272px] shadow-2xl">{content}</aside>
        </div>
      )}
    </>
  )
}
