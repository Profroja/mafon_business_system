import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type Accent = 'navy' | 'green' | 'orange' | 'red' | 'sky' | 'violet'
const accents: Record<Accent, string> = {
  navy: 'bg-navy-50 text-navy-700',
  green: 'bg-emerald-50 text-emerald-600',
  orange: 'bg-amber-50 text-amber-600',
  red: 'bg-red-50 text-red-600',
  sky: 'bg-sky-50 text-sky-600',
  violet: 'bg-violet-50 text-violet-600',
}

export function KpiCard({
  label,
  value,
  icon: Icon,
  accent = 'navy',
  delta,
  deltaGoodWhenUp = true,
  foot,
  onClick,
}: {
  label: ReactNode
  value: ReactNode
  icon: LucideIcon
  accent?: Accent
  /** percentage change, e.g. 12.4 */
  delta?: number
  deltaGoodWhenUp?: boolean
  foot?: ReactNode
  onClick?: () => void
}) {
  const up = (delta ?? 0) >= 0
  const good = up === deltaGoodWhenUp
  return (
    <div onClick={onClick} className={cn('card flex flex-col gap-3 p-4 sm:p-5', onClick && 'cursor-pointer transition hover:border-navy-200 hover:shadow-md')}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] leading-snug font-medium text-slate-500">{label}</p>
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', accents[accent])}>
          <Icon className="size-[18px]" strokeWidth={2} />
        </span>
      </div>
      <p className="text-xl font-semibold tracking-tight text-slate-900 sm:text-[22px]">{value}</p>
      {(delta !== undefined || foot) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          {delta !== undefined && (
            <span className={cn('inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold', good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
              {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(delta).toFixed(1)}%
            </span>
          )}
          {foot}
        </div>
      )}
    </div>
  )
}
