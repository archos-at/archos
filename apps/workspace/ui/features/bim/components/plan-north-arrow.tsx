'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'

import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'

import { onCameraFrameOf, screenAxes } from '../lib/camera-frame'
import { arrowDegrees, northInRenderFrame, type TrueNorth } from '../lib/true-north'

export function PlanNorthArrow({
  canvasRef,
  trueNorth,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  trueNorth: TrueNorth | null
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const needleRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const north = northInRenderFrame(trueNorth)
    return onCameraFrameOf(canvas, (frame) => {
      const axes = screenAxes(frame)
      const degrees = axes ? arrowDegrees(axes(north)) : null
      if (rootRef.current) rootRef.current.style.visibility = degrees === null ? 'hidden' : 'visible'
      if (degrees !== null && needleRef.current) needleRef.current.style.transform = `rotate(${degrees.toFixed(1)}deg)`
    })
  }, [canvasRef, trueNorth])

  return (
    <div
      ref={rootRef}
      data-testid="model-north-arrow"
      role="img"
      aria-label={t(trueNorth ? 'viewer.north.true' : 'viewer.north.project')}
      className="text-foreground/70 pointer-events-none absolute right-4 bottom-12 z-10 flex flex-col items-center select-none"
      style={{ visibility: 'hidden' }}
    >
      <svg ref={needleRef} viewBox="0 0 24 24" className="size-6" aria-hidden="true">
        <path d="M12 2 L17 20 L12 16 L7 20 Z" fill="currentColor" />
      </svg>
      <span className="text-[10px] font-medium">{t('viewer.north.letter')}</span>
    </div>
  )
}
