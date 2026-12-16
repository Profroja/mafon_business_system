import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, FileText, Upload, X } from 'lucide-react'
import { toast } from '@/lib/alert'
import { toastError } from '@/lib/errors'
import { attachmentDataUrl } from '@/lib/api'
import { Button } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

export type Attachment = { url: string; pdf: boolean; name: string }

/** Take a photo (phone camera) or upload a photo/PDF of a receipt or slip; shows a small preview with a remove button. */
export function AttachmentPicker({ value, onChange, invalid }: { value: Attachment | null; onChange: (a: Attachment | null) => void; invalid?: boolean }) {
  const { t } = useTranslation()
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const pick = async (file?: File) => {
    if (!file) return
    const pdf = file.type === 'application/pdf'
    if (!pdf && !file.type.startsWith('image/')) return
    try {
      const url = await attachmentDataUrl(file)
      // the server takes files up to 5 MB (base64 adds a third)
      if (url.length > 6.8 * 1024 * 1024) return toast.error(t('sales.attachmentTooBig'))
      onChange({ url, pdf, name: file.name })
    } catch (e) {
      toastError(e)
    }
  }

  return (
    <div>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {value ? (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
          {value.pdf ? (
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-red-50 text-red-600">
              <FileText className="size-5" />
            </span>
          ) : (
            <img src={value.url} alt="" className="size-12 shrink-0 rounded-md object-cover ring-1 ring-line" />
          )}
          <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">{value.name || t('sales.attachmentPdf')}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
            aria-label={t('product.remove')}
            title={t('product.remove')}
          >
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <div className={cn('grid grid-cols-2 gap-1.5 rounded-lg', invalid && 'ring-2 ring-red-300 ring-offset-2')}>
          <Button type="button" variant="secondary" size="sm" icon={Camera} onClick={() => cameraRef.current?.click()}>
            {t('sales.takePhoto')}
          </Button>
          <Button type="button" variant="secondary" size="sm" icon={Upload} onClick={() => fileRef.current?.click()}>
            {t('sales.uploadFile')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** Link to an uploaded receipt/slip: a photo preview, or a file link for PDFs. */
export function AttachmentLink({ url, label, className }: { url: string; label: string; className?: string }) {
  const pdf = /\.pdf$/i.test(url)
  return (
    <a href={url} target="_blank" rel="noreferrer" title={label} className={cn('group block overflow-hidden rounded-xl border border-slate-200', className)}>
      {pdf ? (
        <span className="flex items-center gap-2 px-3 py-3 text-[13px] font-medium text-navy-800 group-hover:bg-slate-50">
          <FileText className="size-4" /> {label}
        </span>
      ) : (
        <img src={url} alt={label} className="max-h-72 w-full bg-slate-50 object-contain" />
      )}
    </a>
  )
}
