import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

/** Quantity box that accepts decimals (0.5, 1.25...) and keeps the typed text while editing */
export function QtyInput({ value, max, onCommit }: { value: number; max: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(String(value))
  }, [value, focused])
  const n = Number(text)
  const over = n > max
  return (
    <input
      inputMode="decimal"
      value={text}
      onFocus={(e) => {
        setFocused(true)
        e.target.select()
      }}
      onChange={(e) => {
        const v = e.target.value
          .replace(',', '.')
          .replace(/[^\d.]/g, '')
          .replace(/(\..*)\./g, '$1')
          .replace(/^(\d*\.\d{0,2}).*$/, '$1')
        setText(v)
        const k = Number(v)
        if (k > 0 && k <= max) onCommit(k)
      }}
      onBlur={() => {
        setFocused(false)
        if (n > 0) onCommit(n)
        else setText(String(value))
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={cn('tabular h-7 w-16 border-x border-slate-200 text-center text-[13px] font-semibold outline-none focus:bg-navy-50/40', over && 'bg-red-50 text-red-700')}
    />
  )
}
