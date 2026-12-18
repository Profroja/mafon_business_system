import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { compact, cn, tzs } from '@/lib/utils'

// Validated pair (light surface): navy + teal. Single-series charts use SERIES[0].
export const SERIES = ['#30528a', '#00a3a3']
const GRID = '#eceef2'
const AXIS_TEXT = '#64748b'

function TipBox({ title, rows }: { title: ReactNode; rows: { color: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <div className="min-w-40 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <p className="mb-1 font-medium text-slate-500">{title}</p>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="size-2 rounded-full" style={{ background: r.color }} />
            {r.label}
          </span>
          <span className="tabular font-semibold text-slate-900">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

/** Single-series trend with area wash and crosshair tooltip */
export function TrendChart({ data, label, height = 260 }: { data: { label: string; value: number }[]; label: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.16} />
            <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#d5d9e0' }} tick={{ fill: AXIS_TEXT, fontSize: 12 }} interval="preserveStartEnd" minTickGap={16} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS_TEXT, fontSize: 12 }} tickFormatter={(v) => compact(v)} width={48} />
        <Tooltip
          cursor={{ stroke: '#94a3b8', strokeWidth: 1 }}
          content={({ active, payload, label: l }) => (active && payload?.length ? <TipBox title={l} rows={[{ color: SERIES[0], label, value: tzs(Number(payload[0].value)) }]} /> : null)}
        />
        <Area type="monotone" dataKey="value" stroke={SERIES[0]} strokeWidth={2} fill="url(#trendFill)" activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: SERIES[0] }} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Two-series grouped columns (e.g. sales vs expenses). Same unit, one axis. */
export function GroupedColumns({
  data,
  keys,
  height = 280,
  colors = SERIES,
  wide = false,
}: {
  data: Record<string, string | number>[]
  keys: { key: string; label: string }[]
  height?: number
  colors?: string[]
  /** thicker columns, for narrow panels */
  wide?: boolean
}) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 px-1 text-xs text-slate-600">
        {keys.map((k, i) => (
          <span key={k.key} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: colors[i] }} />
            {k.label}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={wide ? 1 : 2} barCategoryGap={wide ? '14%' : '28%'}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#d5d9e0' }} tick={{ fill: AXIS_TEXT, fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS_TEXT, fontSize: 12 }} tickFormatter={(v) => compact(v)} width={48} />
          <Tooltip
            cursor={{ fill: 'rgba(148,163,184,0.12)' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? <TipBox title={label} rows={payload.map((p, i) => ({ color: colors[i], label: keys[i]?.label, value: tzs(Number(p.value)) }))} /> : null
            }
          />
          {keys.map((k, i) => (
            <Bar key={k.key} dataKey={k.key} fill={colors[i]} radius={[4, 4, 0, 0]} maxBarSize={22} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal bar list in HTML: label, bar, value at the tip, hover detail */
export function BarList({
  items,
  format = tzs,
  color = SERIES[0],
  onItemClick,
}: {
  items: { key: string; label: ReactNode; value: number; sub?: ReactNode; detail?: ReactNode }[]
  format?: (v: number) => string
  color?: string
  onItemClick?: (key: string) => void
}) {
  const max = Math.max(1, ...items.map((i) => i.value))
  const [hover, setHover] = useState<string | null>(null)
  return (
    <ul className="space-y-3.5">
      {items.map((it) => (
        <li
          key={it.key}
          onMouseEnter={() => setHover(it.key)}
          onMouseLeave={() => setHover(null)}
          onClick={onItemClick ? () => onItemClick(it.key) : undefined}
          className={cn('group relative', onItemClick && 'cursor-pointer')}
        >
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate font-medium text-slate-700">{it.label}</span>
            <span className="tabular shrink-0 font-semibold text-slate-900">{format(it.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(it.value / max) * 100}%`, background: color, opacity: hover && hover !== it.key ? 0.45 : 1 }} />
          </div>
          {it.sub && <p className="mt-1 text-xs text-slate-500">{it.sub}</p>}
          {hover === it.key && it.detail && (
            <div className="pointer-events-none absolute right-0 bottom-full z-10 mb-1 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-[var(--shadow-pop)]">{it.detail}</div>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Thin stacked share bar (e.g. payment mix) with legend */
export function ShareBar({ items }: { items: { key: string; label: string; value: number; color: string }[] }) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
        {items.map((i) => (
          <div key={i.key} title={`${i.label}: ${tzs(i.value)}`} style={{ width: `${(i.value / total) * 100}%`, background: i.color }} />
        ))}
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px]">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-slate-600">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ background: i.color }} />
              <span className="truncate">{i.label}</span>
            </span>
            <span className="tabular font-medium text-slate-900">{((i.value / total) * 100).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Fixed slice order for pie charts; slices past the 7th fold into "Other" (gray)
export const PIE = ['#30528a', '#00a3a3', '#f47230', '#f2a600', '#d1528a', '#257de0', '#2f9e5b']
const OTHER = '#a3acb9'

/** Single-series vertical columns (histogram style), e.g. sales per day */
export function ColumnChart({ data, label, height = 280, allLabels = false }: { data: { label: string; value: number }[]; label: string; height?: number; allLabels?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="18%">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#d5d9e0' }} tick={{ fill: AXIS_TEXT, fontSize: 12 }} interval={allLabels ? 0 : 'preserveStartEnd'} minTickGap={12} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS_TEXT, fontSize: 12 }} tickFormatter={(v) => compact(v)} width={48} />
        <Tooltip
          cursor={{ fill: 'rgba(148,163,184,0.12)' }}
          content={({ active, payload, label: l }) => (active && payload?.length ? <TipBox title={l} rows={[{ color: SERIES[0], label, value: tzs(Number(payload[0].value)) }]} /> : null)}
        />
        <Bar dataKey="value" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Pie chart with a legend table (name, amount, share) beside it */
export function PieShare({
  items,
  format = tzs,
  emptyText,
  otherLabel,
}: {
  items: { key: string; label: string; value: number }[]
  format?: (v: number) => string
  emptyText: string
  otherLabel: string
}) {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value)
  const shown = sorted.length > PIE.length ? [...sorted.slice(0, PIE.length - 1), { key: '__other', label: otherLabel, value: sorted.slice(PIE.length - 1).reduce((a, i) => a + i.value, 0) }] : sorted
  const slices = shown.map((s, i) => ({ ...s, color: s.key === '__other' ? OTHER : PIE[i] }))
  const total = slices.reduce((a, i) => a + i.value, 0)
  if (!total) return <p className="py-10 text-center text-sm text-slate-500">{emptyText}</p>
  return (
    <div className="@container">
      <div className="grid items-center gap-4 @md:grid-cols-[220px_minmax(0,1fr)]">
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="label" innerRadius={0} outerRadius={100} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
              {slices.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TipBox
                    title={payload[0].name}
                    rows={[{ color: String(payload[0].payload.color), label: `${((Number(payload[0].value) / total) * 100).toFixed(1)}%`, value: format(Number(payload[0].value)) }]}
                  />
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <ul className="space-y-2 text-[13px]">
          {slices.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-slate-600">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="tabular shrink-0 font-medium text-slate-900">
                {format(s.value)} <span className="ml-1 text-slate-400">{((s.value / total) * 100).toFixed(1)}%</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
