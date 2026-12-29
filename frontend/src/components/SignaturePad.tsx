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

  // size the drawing surface to the box it sits in; again whenever the box changes (popup opening, phone turned)
  useEffect(() => {
    const c = ref.current!
    const fit = () => {
      const ratio = window.devicePixelRatio || 1
      const w = Math.round(c.offsetWidth * ratio)
      const h = Math.round(c.offsetHeight * ratio)
      if (!w || !h || (c.width === w && c.height === h)) return
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.lineWidth = 2.4
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#0f2a5c'
      setEmpty(true) // resizing wipes the drawing
      onChange('')
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    return () => ro.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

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
    const ctx = c.getContext('2d')!
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.restore()
    setEmpty(true)
    onChange('')
  }

  return (
    <div>
      <div className={cn('relative h-44 overflow-hidden overscroll-contain select-none sm:h-36 rounded-xl border-2 border-dashed bg-white', invalid ? 'border-red-400' : 'border-slate-300')}>
        <canvas ref={ref} className="absolute inset-0 size-full cursor-crosshair touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {empty && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-slate-400">
            <PenLine className="size-4" />
            {t('sign.here')}
          </span>
        )}
        <span className="pointer-events-none absolute right-6 bottom-6 left-6 border-b border-slate-300" />
      </div>
      <button type="button" onClick={clear} className="mt-1.5 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] text-slate-500 hover:text-slate-800">
        <Eraser className="size-3.5" />
        {t('sign.clear')}
      </button>
    </div>
  )
}
