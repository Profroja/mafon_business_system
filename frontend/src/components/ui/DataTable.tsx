import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Inbox } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn, num } from '@/lib/utils'
import { EmptyState } from './primitives'

export interface Column<T> {
  key: string
  header: ReactNode
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number
  align?: 'left' | 'right' | 'center'
  className?: string
  /** hide the column on screens narrower than this ('wide' = 1800px) */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'wide' | 'xwide'
}

const hide = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
  '2xl': 'hidden 2xl:table-cell',
  wide: 'hidden min-[1800px]:table-cell',
  xwide: 'hidden min-[2200px]:table-cell',
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  pageSize = 10,
  initialSort,
  emptyTitle,
  emptyText,
  dense,
  serial = true,
  foot,
  footLabel,
  compact,
}: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  onRowClick?: (row: T) => void
  pageSize?: number
  initialSort?: { key: string; dir: 'asc' | 'desc' }
  emptyTitle?: ReactNode
  emptyText?: ReactNode
  dense?: boolean
  /** S/N column (on by default; every table in the system has one): the row's position in the current order, counting across pages */
  serial?: boolean
  /** totals row under the table (all rows, not just this page), keyed by column; footLabel goes in the first column */
  foot?: Partial<Record<string, ReactNode>>
  footLabel?: ReactNode
  /** tighter side padding for tables with many columns */
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [sort, setSort] = useState(initialSort ?? null)
  const [page, setPage] = useState(0)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col?.sortValue) return rows
    const get = col.sortValue
    return [...rows].sort((a, b) => {
      const va = get(a)
      const vb = get(b)
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))
      return sort.dir === 'asc' ? r : -r
    })
  }, [rows, sort, columns])

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  useEffect(() => {
    setPage(0)
  }, [rows.length, sort])
  const current = Math.min(page, pages - 1)
  const visible = sorted.slice(current * pageSize, current * pageSize + pageSize)

  const toggleSort = (key: string) => setSort((s) => (s?.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }))

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-line bg-slate-100/80">
              {serial && <th className="w-12 py-2.5 pr-2 pl-5 text-left text-[12px] font-semibold whitespace-nowrap text-slate-700">{t('table.serial')}</th>}
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    compact ? 'px-2.5' : 'px-4',
                    'py-2.5 text-left text-[12px] font-semibold whitespace-nowrap text-slate-700 first:pl-5 last:pr-5',
                    c.align === 'right' && 'text-right',
                    c.align === 'center' && 'text-center',
                    c.hideBelow && hide[c.hideBelow],
                  )}
                >
                  {c.sortValue ? (
                    <button onClick={() => toggleSort(c.key)} className={cn('inline-flex cursor-pointer items-center gap-1 hover:text-navy-800', sort?.key === c.key && 'text-navy-800')}>
                      {c.header}
                      {sort?.key === c.key ? sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-50" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((row, i) => (
              <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={cn('transition-colors', onRowClick && 'cursor-pointer hover:bg-navy-50/40')}>
                {serial && <td className={cn('tabular w-12 pr-2 pl-5 whitespace-nowrap text-slate-500', dense ? 'py-2' : 'py-3')}>{current * pageSize + i + 1}</td>}
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      compact ? 'px-2.5' : 'px-4',
                      'whitespace-nowrap text-slate-700 first:pl-5 last:pr-5',
                      dense ? 'py-2' : 'py-3',
                      c.align === 'right' && 'tabular text-right',
                      c.align === 'center' && 'text-center',
                      c.hideBelow && hide[c.hideBelow],
                      c.className,
                    )}
                  >
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {foot && rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                {serial && <td className="py-3 pr-2 pl-5" />}
                {columns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn(
                      compact ? 'px-2.5' : 'px-4',
                      'py-3 whitespace-nowrap first:pl-5 last:pr-5',
                      c.align === 'right' && 'tabular text-right',
                      c.align === 'center' && 'text-center',
                      c.hideBelow && hide[c.hideBelow],
                    )}
                  >
                    {foot[c.key] ?? (i === 0 ? footLabel : null)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && <EmptyState icon={Inbox} title={emptyTitle ?? t('common.noResults')} text={emptyText ?? t('common.noResultsText')} />}
      </div>
      {rows.length > pageSize && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-slate-500 sm:flex-row">
          <span>{t('table.showing', { from: num(current * pageSize + 1), to: num(Math.min(sorted.length, (current + 1) * pageSize)), total: num(sorted.length) })}</span>
          <div className="flex items-center gap-1">
            <PageBtn disabled={current === 0} onClick={() => setPage(current - 1)}>
              <ChevronLeft className="size-4" />
            </PageBtn>
            {pageList(current, pages).map((p, i) =>
              p === -1 ? (
                <span key={`e${i}`} className="px-1.5">
                  …
                </span>
              ) : (
                <PageBtn key={p} active={p === current} onClick={() => setPage(p)}>
                  {p + 1}
                </PageBtn>
              ),
            )}
            <PageBtn disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
              <ChevronRight className="size-4" />
            </PageBtn>
          </div>
        </div>
      )}
    </div>
  )
}

function pageList(cur: number, total: number) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i)
  const set = new Set([0, total - 1, cur, cur - 1, cur + 1])
  const arr = [...set].filter((p) => p >= 0 && p < total).sort((a, b) => a - b)
  const out: number[] = []
  arr.forEach((p, i) => {
    if (i > 0 && p - arr[i - 1] > 1) out.push(-1)
    out.push(p)
  })
  return out
}

function PageBtn({ children, active, disabled, onClick }: { children: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'tabular grid h-8 min-w-8 cursor-pointer place-items-center rounded-lg px-2 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-100',
      )}
    >
      {children}
    </button>
  )
}

/** S/N header cell for hand-built tables, matching DataTable's own. */
export function SnTh({ className }: { className?: string }) {
  const { t } = useTranslation()
  return <th className={cn('w-12 py-2.5 pr-2 pl-5 text-left whitespace-nowrap', className)}>{t('table.serial')}</th>
}

/** S/N body cell for hand-built tables. */
export function SnTd({ n, className }: { n: number; className?: string }) {
  return <td className={cn('tabular w-12 py-3 pr-2 pl-5 whitespace-nowrap text-slate-500', className)}>{n}</td>
}

/** A column header split over two lines at the space nearest the middle, so a long title does not widen its column */
export function TwoLine({ text }: { text: string }) {
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index!)
  if (!spaces.length) return <>{text}</>
  const i = spaces.reduce((best, x) => (Math.abs(x - text.length / 2) < Math.abs(best - text.length / 2) ? x : best))
  return (
    <span className="inline-block leading-tight">
      {text.slice(0, i)}
      <br />
      {text.slice(i + 1)}
    </span>
  )
}
