'use client'

import { useEffect, useMemo, useRef, type JSX, type RefObject } from 'react'

import { useLocale } from '@/i18n'

import { onCameraFrameOf } from '../lib/camera-frame'
import { scaleBar } from '../lib/plan-scale'

export function PlanScaleBar({ canvasRef }: { canvasRef: RefObject<HTMLCanvasElement | null> }): JSX.Element {
  const { locale } = useLocale()
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }), [locale])
  const rootRef = useRef<HTMLDivElement | null>(null)
  const barRef = useRef<HTMLDivElement | null>(null)
  const labelRef = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return onCameraFrameOf(canvas, (frame) => {
      const bar = scaleBar(frame.pixelsPerMetre)
      const root = rootRef.current
      if (!root) return
      root.style.visibility = bar ? 'visible' : 'hidden'
      if (!bar || !barRef.current || !labelRef.current) return
      barRef.current.style.width = `${Math.round(bar.pixels)}px`
      const text = `${number.format(bar.metres)} m`
      if (labelRef.current.textContent !== text) labelRef.current.textContent = text
    })
  }, [canvasRef, number])

  return (
    <div
      ref={rootRef}
      data-testid="model-scale-bar"
      aria-hidden="true"
      className="text-foreground/70 pointer-events-none absolute right-4 bottom-4 z-10 flex flex-col items-end gap-0.5 select-none"
      style={{ visibility: 'hidden' }}
    >
      <span ref={labelRef} className="text-[10px] font-medium tabular-nums" />
      <div ref={barRef} className="border-foreground/60 h-1.5 border-x border-b" />
    </div>
  )
}
