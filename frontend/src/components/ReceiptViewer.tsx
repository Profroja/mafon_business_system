import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Paperclip } from 'lucide-react'
import { Modal } from '@/components/ui/overlays'
import { AttachmentLink } from '@/components/AttachmentPicker'

/** Small "📎 Receipt" buttons that open the uploaded photo (or PDF) in a popup in the middle of the screen.
 *  Returns the button maker and the popup element to render once. */
export function useReceiptViewer(): [(url: string | null | undefined, label: string, text?: string) => ReactNode, ReactNode] {
  const { t } = useTranslation()
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null)
  const button = (url: string | null | undefined, label: string, text?: string) =>
    url ? (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setPhoto({ url, label })
        }}
        title={label}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-navy-50 px-1.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap text-navy-800 hover:bg-navy-100"
      >
        <Paperclip className="size-3" /> {text ?? t('closing.receiptPhoto')}
      </button>
    ) : null
  const viewer = photo && (
    <Modal open centered size="lg" onClose={() => setPhoto(null)} title={photo.label}>
      <AttachmentLink url={photo.url} label={photo.label} className="[&_img]:max-h-[70vh]" />
    </Modal>
  )
  return [button, viewer]
}
