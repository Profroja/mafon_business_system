import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SearchOption = { value: string; label: string; hint?: string; keywords?: string }

/** A select you can type into: the list narrows as the user types (name, SKU or any keywords). */
export function SearchSelect({
  value,
  onChange,
  options,
  placeholder,
  emptyText,
  invalid,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  options: SearchOption[]
  placeholder?: string
  emptyText?: string
  invalid?: boolean
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const selected = options.find((o) => o.value === value)

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return options
    return options.filter((o) => {
      const hay = `${o.label} ${o.keywords ?? ''}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [q, options])

  // Close when clicking anywhere else
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const pick = (o: SearchOption) => {
    onChange(o.value)
    setQ('')
    setOpen(false)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, shown.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && shown[active]) {
        e.preventDefault()
        pick(shown[active])
      }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation() // close the list, not the window it sits in
      setOpen(false)
      setQ('')
    }
  }

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
      <input
        className={cn('input pr-9 pl-9', invalid && 'border-red-400 focus:border-red-500 focus:ring-red-100', !open && selected && 'font-medium text-slate-900')}
        value={open ? q : (selected?.label ?? '')}
        placeholder={open && selected ? selected.label : (placeholder ?? t('common.typeToSearch'))}
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        onFocus={() => {
          setOpen(true)
          setActive(0)
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onKeyDown={onKey}
      />
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" />
      {open && (
        <ul ref={list} role="listbox" className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
          {shown.length === 0 && <li className="px-3 py-3 text-center text-sm text-slate-500">{options.length ? t('common.noResults') : (emptyText ?? t('common.noResults'))}</li>}
          {shown.map((o, i) => (
            <li
              key={o.value}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm', i === active ? 'bg-slate-100' : '', o.value === value && 'font-medium text-navy-800')}
            >
              <span className="flex min-w-0 items-center gap-2">
                {o.value === value ? <Check className="size-4 shrink-0" /> : <span className="size-4 shrink-0" />}
                <span className="truncate">{o.label}</span>
              </span>
              {o.hint && <span className="tabular shrink-0 text-xs text-slate-500">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
