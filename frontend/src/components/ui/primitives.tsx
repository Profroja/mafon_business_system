import { forwardRef, useLayoutEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { ChevronDown, Loader2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { panelBar, type PanelTone } from './Panel'

// ── Button ────────────────────────────────────────────────────────

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline'
type Size = 'sm' | 'md' | 'lg' | 'icon'

const variants: Record<Variant, string> = {
  primary: 'bg-navy-900 text-white hover:bg-navy-800 shadow-sm',
  secondary: 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-xs',
  outline: 'border border-navy-200 text-navy-800 bg-navy-50/60 hover:bg-navy-50',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
}
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-lg',
  lg: 'h-11 px-5 text-[15px] gap-2 rounded-xl',
  icon: 'h-9 w-9 rounded-lg justify-center',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: LucideIcon
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'primary', size = 'md', icon: Icon, loading, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100 disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" strokeWidth={2} /> : null}
      {children}
    </button>
  )
})

// ── Card ──────────────────────────────────────────────────────────

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('card', className)}>{children}</div>
}

/** Coloured title bar at the top of a card, as on the dashboards (navy unless a tone is given). */
export function CardHeader({
  title,
  subtitle,
  action,
  className,
  tone = 'navy',
  icon: Icon,
}: {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  className?: string
  tone?: PanelTone
  icon?: LucideIcon
}) {
  return (
    <div className={cn('-m-px mb-0 flex items-center justify-between gap-x-3 gap-y-2 rounded-t-[var(--radius-card)] px-4 py-3 text-white sm:px-5', panelBar[tone], className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && <Icon className="size-5 shrink-0" strokeWidth={2.2} />}
        <div className="min-w-0">
          <h3 className="text-[15px] leading-tight font-bold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-white/75">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

// ── Badge ─────────────────────────────────────────────────────────

export type Tone = 'neutral' | 'navy' | 'green' | 'orange' | 'red' | 'blue' | 'violet'
const tones: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  navy: 'bg-navy-50 text-navy-800 ring-navy-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  orange: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
}
const dots: Record<Tone, string> = {
  neutral: 'bg-slate-400',
  navy: 'bg-navy-600',
  green: 'bg-emerald-500',
  orange: 'bg-amber-500',
  red: 'bg-red-500',
  blue: 'bg-sky-500',
  violet: 'bg-violet-500',
}

export function Badge({ tone = 'neutral', dot = true, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', tones[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full', dots[tone])} />}
      {children}
    </span>
  )
}

// ── Form fields ───────────────────────────────────────────────────

export function Field({ label, hint, error, required, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      {label && (
        <label className="label">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon; invalid?: boolean; suffix?: ReactNode }>(function Input(
  { icon: Icon, invalid, suffix, className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />}
      <input ref={ref} className={cn('input', Icon && 'pl-9', suffix ? 'pr-14' : '', invalid && 'border-red-400 focus:border-red-500 focus:ring-red-100', className)} {...rest} />
      {suffix && <span className="absolute top-1/2 right-3 -translate-y-1/2 text-xs font-medium text-slate-400">{suffix}</span>}
    </div>
  )
})

/** Groups a plain number string with thousands commas: "1250000.5" → "1,250,000.5" */
export function groupDigits(raw: string) {
  if (!raw) return ''
  const [int, dec] = raw.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return dec !== undefined ? `${grouped}.${dec}` : grouped
}

/**
 * Number box that shows thousands commas while typing (1,250,000) but hands back the plain number string ("1250000").
 * `decimals` allows one decimal point (quantities in kilos, metres…); amounts in TZS are whole shillings.
 */
export function AmountInput({
  value,
  onValueChange,
  decimals = false,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string | number
  onValueChange: (raw: string) => void
  decimals?: boolean
  icon?: LucideIcon
  invalid?: boolean
  suffix?: ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  const caret = useRef<number | null>(null) // digits before the cursor, to put it back after commas move
  const raw = String(value ?? '')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || caret.current === null || document.activeElement !== el) return
    let seen = 0
    let pos = 0
    while (pos < el.value.length && seen < caret.current) {
      if (/[\d.]/.test(el.value[pos])) seen++
      pos++
    }
    el.setSelectionRange(pos, pos)
    caret.current = null
  })
  return (
    <Input
      ref={ref}
      type="text"
      inputMode={decimals ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={groupDigits(raw)}
      onChange={(e) => {
        const typed = e.target.value
        const before = typed.slice(0, e.target.selectionStart ?? typed.length)
        let clean = typed.replace(decimals ? /[^\d.]/g : /\D/g, '')
        if (decimals) {
          const i = clean.indexOf('.')
          if (i >= 0) clean = clean.slice(0, i + 1) + clean.slice(i + 1).replace(/\./g, '')
        }
        clean = clean.replace(/^0+(?=\d)/, '')
        caret.current = before.replace(decimals ? /[^\d.]/g : /\D/g, '').length
        onValueChange(clean)
      }}
      {...rest}
    />
  )
}

export function Select({ className, invalid, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <select className={cn('input cursor-pointer appearance-none pr-9', invalid && 'border-red-400', className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" />
    </div>
  )
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn('input h-auto min-h-[84px] resize-y py-2', className)} {...rest} />
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex cursor-pointer items-center gap-3 text-sm text-slate-700" role="switch" aria-checked={checked}>
      <span className={cn('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-navy-800' : 'bg-slate-300')}>
        <span className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
      {label}
    </button>
  )
}

// ── Segmented control ─────────────────────────────────────────────

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('inline-flex rounded-lg bg-slate-100 p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            'cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition',
            value === o.value ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ── Page header, empty state, avatar ──────────────────────────────

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 md:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: ReactNode; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 grid size-12 place-items-center rounded-full bg-slate-100 text-slate-400">
        <Icon className="size-6" />
      </div>
      <p className="font-medium text-slate-800">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

const avatarColors = [
  'bg-navy-100 text-navy-800',
  'bg-emerald-100 text-emerald-800',
  'bg-amber-100 text-amber-800',
  'bg-sky-100 text-sky-800',
  'bg-violet-100 text-violet-800',
  'bg-rose-100 text-rose-800',
]
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const hash = [...name].reduce((a, c) => a + c.charCodeAt(0), 0)
  const init = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        avatarColors[hash % avatarColors.length],
        size === 'sm' ? 'size-7 text-[11px]' : size === 'lg' ? 'size-12 text-base' : 'size-9 text-xs',
      )}
    >
      {init}
    </span>
  )
}
