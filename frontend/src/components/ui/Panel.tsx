import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Dashboard building blocks: bright stat tiles and panels with a coloured title bar.
 * Text on the colours is white; tables inside panels keep the normal dark text.
 */
export type PanelTone = 'navy' | 'blue' | 'green' | 'orange' | 'violet' | 'teal' | 'rose'

const tile: Record<PanelTone, string> = {
  navy: 'from-navy-800 to-navy-600',
  blue: 'from-blue-700 to-blue-500',
  green: 'from-emerald-700 to-emerald-500',
  orange: 'from-orange-600 to-amber-500',
  violet: 'from-violet-700 to-violet-500',
  teal: 'from-teal-700 to-teal-500',
  rose: 'from-rose-700 to-rose-500',
}

const bar: Record<PanelTone, string> = {
  navy: 'bg-navy-800',
  blue: 'bg-blue-700',
  green: 'bg-emerald-700',
  orange: 'bg-orange-600',
  violet: 'bg-violet-700',
  teal: 'bg-teal-700',
  rose: 'bg-rose-700',
}

export const panelBar = bar

/** Light tint of the panel colour, for the totals row */
export const panelTint: Record<PanelTone, string> = {
  navy: 'bg-navy-50',
  blue: 'bg-blue-50',
  green: 'bg-emerald-50',
  orange: 'bg-orange-50',
  violet: 'bg-violet-50',
  teal: 'bg-teal-50',
  rose: 'bg-rose-50',
}

export function StatTile({
  tone,
  icon: Icon,
  label,
  value,
  delta,
  goodWhenUp = true,
  foot,
  onClick,
}: {
  tone: PanelTone
  icon: LucideIcon
  label: ReactNode
  value: ReactNode
  /** percentage change, shown with an arrow */
  delta?: number
  goodWhenUp?: boolean
  foot?: ReactNode
  onClick?: () => void
}) {
  const up = (delta ?? 0) >= 0
  return (
    <div
      onClick={onClick}
      className={cn(
        'relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl bg-linear-to-br p-4 text-white shadow-md',
        tile[tone],
        onClick && 'cursor-pointer transition hover:-translate-y-0.5 hover:shadow-lg',
      )}
    >
      <span className="pointer-events-none absolute -top-6 -right-6 size-24 rounded-full bg-white/10" />
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/15">
          <Icon className="size-5" strokeWidth={2.2} />
        </span>
        <p className="text-[13px] leading-snug font-semibold text-white/95">{label}</p>
      </div>
      <p className="tabular text-xl leading-tight font-bold tracking-tight break-words 2xl:text-[21px]">{value}</p>
      {(delta !== undefined || foot) && (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-white/85">
          {delta !== undefined && (
            <span className={cn('inline-flex items-center rounded px-1 font-semibold', up === goodWhenUp ? 'bg-white/20' : 'bg-black/20')}>
              {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {up ? '+' : '−'}
              {Math.abs(delta).toFixed(0)}%
            </span>
          )}
          {foot}
        </p>
      )}
    </div>
  )
}

export function Panel({
  tone,
  icon: Icon,
  title,
  subtitle,
  action,
  footer,
  className,
  children,
}: {
  tone: PanelTone
  icon: LucideIcon
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  footer?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border border-line bg-white shadow-[var(--shadow-card)]', className)}>
      <header className={cn('-m-px mb-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-t-xl px-4 py-3 text-white sm:px-5', bar[tone])}>
        <div className="flex min-w-0 items-center gap-2.5">
          <Icon className="size-5 shrink-0" strokeWidth={2.2} />
          <div className="min-w-0">
            <h3 className="text-[15px] leading-tight font-bold">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-white/75">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="min-w-0 flex-1 overflow-hidden rounded-b-xl">{children}</div>
      {footer && <div className="border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
    </section>
  )
}

/** Table styles used inside panels */
export const pt = {
  table: 'w-full text-[12.5px]',
  head: 'border-b border-line bg-slate-100/80 text-left text-[12px] font-semibold whitespace-nowrap text-slate-700',
  th: 'px-2.5 py-2.5 first:pl-4 last:pr-4',
  /** compact S/N cells for panel tables */
  sn: 'w-9 pr-1 pl-4',
  row: 'border-b border-slate-100 last:border-0',
  td: 'px-2.5 py-2.5 first:pl-4 last:pr-4',
  num: 'tabular text-right whitespace-nowrap',
  foot: 'border-t-2 border-line font-bold text-slate-900',
}

/** Small pill badge, as in the status columns */
export function Pill({ tone, children }: { tone: 'green' | 'orange' | 'red' | 'blue' | 'slate'; children: ReactNode }) {
  const c = {
    green: 'bg-emerald-100 text-emerald-800',
    orange: 'bg-orange-100 text-orange-800',
    red: 'bg-red-100 text-red-700',
    blue: 'bg-blue-100 text-blue-800',
    slate: 'bg-slate-100 text-slate-600',
  }[tone]
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', c)}>{children}</span>
}
