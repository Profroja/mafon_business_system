import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eraser, PenLine } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Draw a signature with a finger, pen or mouse. onChange gets a PNG data URL, or '' when empty. */
export function SignaturePad({ onChange, invalid }: { onChange: (dataUrl: string) => void; invalid?: boolean }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const c = ref.current!
    const ratio = window.devicePixelRatio || 1
    c.width = c.offsetWidth * ratio
    c.height = c.offsetHeight * ratio
    const ctx = c.getContext('2d')!
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0f2a5c'
  }, [])

  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    ref.current!.setPointerCapture(e.pointerId)
    drawing.current = true
    const ctx = ref.current!.getContext('2d')!
    const [x, y] = point(e)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 0.1, y + 0.1)
    ctx.stroke()
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return
    const ctx = ref.current!.getContext('2d')!
    const [x, y] = point(e)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  const up = () => {
    if (!drawing.current) return
    drawing.current = false
    setEmpty(false)
    onChange(ref.current!.toDataURL('image/png'))
  }
  const clear = () => {
    const c = ref.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setEmpty(true)
    onChange('')
  }

  return (
    <div>
      <div className={cn('relative h-36 overflow-hidden rounded-xl border-2 border-dashed bg-white', invalid ? 'border-red-400' : 'border-slate-300')}>
        <canvas ref={ref} className="absolute inset-0 size-full cursor-crosshair touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
        {empty && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-slate-400">
            <PenLine className="size-4" />
            {t('sign.here')}
          </span>
        )}
        <span className="pointer-events-none absolute right-6 bottom-6 left-6 border-b border-slate-300" />
      </div>
      <button type="button" onClick={clear} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-[12.5px] text-slate-500 hover:text-slate-800">
        <Eraser className="size-3.5" />
        {t('sign.clear')}
      </button>
    </div>
  )
}
