import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Download, FileDown, FileSpreadsheet, FileText } from 'lucide-react'
import { Button } from '@/components/ui/primitives'
import { toast } from '@/lib/alert'
import { useCurrentUser } from '@/store/session'
import { downloadExcel, downloadPdf, downloadReportCsv, type ReportDoc } from '@/lib/report'
import { cn } from '@/lib/utils'

/** One "Download" button with PDF, Excel and CSV. Every format uses the same report layout. */
export function ExportMenu({ build, size = 'md', className }: { build: () => ReportDoc; size?: 'sm' | 'md'; className?: string }) {
  const { t } = useTranslation()
  const user = useCurrentUser()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const run = (format: 'pdf' | 'excel' | 'csv') => {
    setOpen(false)
    const doc = build()
    if (user) doc.meta = [...(doc.meta ?? []), { label: t('report.preparedBy'), value: user.name }]
    const label = t(`reports.${format}`)
    if (format === 'pdf') {
      toast(t('reports.exporting', { format: label }))
      downloadPdf(doc)
      return
    }
    if (format === 'excel') downloadExcel(doc)
    else downloadReportCsv(doc)
    toast.success(t('reports.exported', { format: label }))
  }

  const items = [
    { k: 'pdf' as const, icon: FileText, label: t('report.asPdf') },
    { k: 'excel' as const, icon: FileSpreadsheet, label: t('report.asExcel') },
    { k: 'csv' as const, icon: FileDown, label: t('report.asCsv') },
  ]

  return (
    <div ref={ref} className={cn('relative print:hidden', className)}>
      <Button variant="secondary" size={size} icon={Download} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={size === 'sm' ? 'h-9' : undefined}>
        {t('report.download')}
        <ChevronDown className="size-3.5 text-slate-400" />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
          {items.map((x) => (
            <button
              key={x.k}
              role="menuitem"
              onClick={() => run(x.k)}
              className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left text-[13.5px] text-slate-700 hover:bg-slate-50"
            >
              <x.icon className="size-4 text-slate-500" />
              {x.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
