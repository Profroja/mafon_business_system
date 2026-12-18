import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { StatTile, type PanelTone } from './Panel'

type Accent = 'navy' | 'green' | 'orange' | 'red' | 'sky' | 'violet' | 'teal' | 'blue' | 'rose'
const tone: Record<Accent, PanelTone> = { navy: 'blue', blue: 'blue', green: 'green', orange: 'orange', red: 'rose', rose: 'rose', sky: 'teal', teal: 'teal', violet: 'violet' }

/** Summary card used across the pages: the same bright tile as the dashboards. */
export function KpiCard({
  label,
  value,
  icon,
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
  return <StatTile tone={tone[accent]} icon={icon} label={label} value={value} delta={delta} goodWhenUp={deltaGoodWhenUp} foot={foot} onClick={onClick} />
}
