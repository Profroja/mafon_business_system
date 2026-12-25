import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { AmountInput, Input } from '@/components/ui/primitives'
import type { SplitPart } from '@/data/types'
import { cn, num } from '@/lib/utils'

export const SPLIT_METHODS: SplitPart['method'][] = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']

export type SplitRow = { method: SplitPart['method']; amount: string; reference: string }

export const blankSplit = (): SplitRow[] => [
  { method: 'cash', amount: '', reference: '' },
  { method: 'mpesa', amount: '', reference: '' },
]

/** the parts are ready when there are at least two different methods that add up exactly to the total */
export function splitOk(rows: SplitRow[], total: number) {
  const parts = rows.filter((r) => Number(r.amount) > 0)
  return parts.length >= 2 && new Set(parts.map((r) => r.method)).size === parts.length && parts.reduce((a, r) => a + Number(r.amount), 0) === total
}

export const toSplits = (rows: SplitRow[]): SplitPart[] =>
  rows.filter((r) => Number(r.amount) > 0).map((r) => ({ method: r.method, amount: Number(r.amount), reference: r.method === 'cash' ? '' : r.reference.trim() }))

export const fromSplits = (parts?: SplitPart[]): SplitRow[] => (parts?.length ? parts.map((p) => ({ method: p.method, amount: String(p.amount), reference: p.reference ?? '' })) : blankSplit())

/** A sale paid with more than one method, e.g. part cash and part M-Pesa */
export function SplitPayInput({ rows, onChange, total }: { rows: SplitRow[]; onChange: (rows: SplitRow[]) => void; total: number }) {
  const { t } = useTranslation()
  const paid = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0)
  const left = total - paid
  const set = (i: number, patch: Partial<SplitRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const used = new Set(rows.map((r) => r.method))
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-violet-200 bg-violet-50/50 p-2.5">
      <p className="text-[12px] text-violet-900">{t('split.help')}</p>
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-md bg-white p-2 ring-1 ring-violet-100">
          <div className="flex items-center gap-1.5">
            <select className="input h-9 w-32 shrink-0 text-[13px]" value={r.method} onChange={(e) => set(i, { method: e.target.value as SplitRow['method'] })}>
              {SPLIT_METHODS.map((m) => (
                <option key={m} value={m} disabled={m !== r.method && used.has(m)}>
                  {t(`payment.${m}`)}
                </option>
              ))}
            </select>
            <AmountInput className="h-9 min-w-0 flex-1 text-right" value={r.amount} onValueChange={(v) => set(i, { amount: v })} placeholder="0" />
            {rows.length > 2 && (
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
                className="cursor-pointer rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                aria-label={t('common.delete')}
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
          {r.method !== 'cash' && (
            <Input
              className="h-8 text-[12.5px]"
              value={r.reference}
              onChange={(e) => set(i, { reference: e.target.value.toUpperCase() })}
              placeholder={`${t('sales.reference')} · ${t('common.optional')}`}
            />
          )}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        {rows.length < SPLIT_METHODS.length ? (
          <button
            type="button"
            onClick={() => onChange([...rows, { method: SPLIT_METHODS.find((m) => !used.has(m))!, amount: left > 0 ? String(left) : '', reference: '' }])}
            className="inline-flex cursor-pointer items-center gap-1 text-[12.5px] font-semibold text-violet-700 hover:underline"
          >
            <Plus className="size-3.5" />
            {t('split.add')}
          </button>
        ) : (
          <span />
        )}
        <span className={cn('tabular text-[12.5px] font-semibold', left === 0 ? 'text-emerald-700' : 'text-red-600')}>
          {left === 0 ? t('split.balanced') : left > 0 ? t('split.left', { n: num(left) }) : t('split.over', { n: num(-left) })}
        </span>
      </div>
    </div>
  )
}
