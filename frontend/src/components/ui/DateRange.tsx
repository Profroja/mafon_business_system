import { useTranslation } from 'react-i18next'
import { FilterSelect } from './Toolbar'
import { isoDay, startOfDay } from '@/lib/utils'

export type RangeKey = 'today' | '7' | '30' | '90' | 'month' | 'year' | 'all' | 'custom'
export interface RangeValue {
  key: RangeKey
  from: string
  to: string
}

export function rangeBounds(r: RangeValue): [Date, Date] | null {
  const end = new Date()
  const start = startOfDay()
  switch (r.key) {
    case 'all':
      return null
    case 'today':
      return [start, end]
    case '7':
    case '30':
    case '90':
      start.setDate(start.getDate() - (Number(r.key) - 1))
      return [start, end]
    case 'month':
      start.setDate(1)
      return [start, end]
    case 'year':
      start.setMonth(0, 1)
      return [start, end]
    case 'custom': {
      const f = r.from ? startOfDay(new Date(r.from)) : new Date(0)
      const t = r.to ? new Date(r.to) : new Date()
      t.setHours(23, 59, 59, 999)
      return [f, t]
    }
  }
}

export const defaultRange = (key: RangeKey = '30'): RangeValue => {
  const d = new Date()
  const f = new Date()
  f.setDate(f.getDate() - 29)
  return { key, from: isoDay(f), to: isoDay(d) }
}

/**
 * Period picker. With `dates`, the start and end date boxes are always shown:
 * a quick choice fills them in, and editing either date switches to a custom range.
 */
export function DateRangeFilter({ value, onChange, withAll = false, dates = false }: { value: RangeValue; onChange: (v: RangeValue) => void; withAll?: boolean; dates?: boolean }) {
  const { t } = useTranslation()
  const pick = (k: RangeKey) => {
    if (!dates || k === 'custom') return onChange({ ...value, key: k })
    const b = rangeBounds({ ...value, key: k })
    onChange({ key: k, from: b ? isoDay(b[0]) : '', to: isoDay(b ? b[1] : new Date()) })
  }
  const setDate = (part: 'from' | 'to', v: string) => onChange({ ...value, key: 'custom', [part]: v })
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <FilterSelect value={value.key} onChange={(k) => pick(k as RangeKey)} active={value.key !== '30'}>
        <option value="today">{t('period.today')}</option>
        <option value="7">{t('reports.last7')}</option>
        <option value="30">{t('reports.last30')}</option>
        <option value="90">{t('reports.last90')}</option>
        <option value="month">{t('period.month')}</option>
        <option value="year">{t('period.year')}</option>
        {withAll && <option value="all">{t('common.all')}</option>}
        <option value="custom">{t('sales.custom')}</option>
      </FilterSelect>
      {(dates || value.key === 'custom') && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
          {dates && <span>{t('common.from')}</span>}
          <input type="date" value={value.from} max={value.to || isoDay(new Date())} onChange={(e) => setDate('from', e.target.value)} className="input h-9 w-auto" aria-label={t('common.from')} />
          <span className="text-slate-400">{dates ? t('common.to') : '–'}</span>
          <input type="date" value={value.to} min={value.from} max={isoDay(new Date())} onChange={(e) => setDate('to', e.target.value)} className="input h-9 w-auto" aria-label={t('common.to')} />
        </div>
      )}
    </div>
  )
}
