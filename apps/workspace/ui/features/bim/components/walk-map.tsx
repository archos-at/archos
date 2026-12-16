'use client'

import { useEffect, useRef, useState, type JSX, type MouseEvent, type RefObject } from 'react'

import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { capturePosthogException } from '@/lib/analytics/posthog'

import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { onCameraFrameOf, type CameraPose } from '../lib/camera-frame'
import { drawPlan } from '../lib/plan-drawing'
import type { PlanOpenings } from '../lib/plan-openings'
import { EYE_HEIGHT_METRES, WALK_FOV_RADIANS } from '../lib/walk'
import { offMap, onMap, walkMapOf, type WalkMap as WalkMapLayout } from '../lib/walk-map'

const CUT_ABOVE_FEET_METRES = 1
const REDRAW_AFTER_CLIMB_METRES = 1
const SETTLE_MS = 300
const CONE_PX = 22
const CONE = `M0 0L${(CONE_PX * Math.cos(WALK_FOV_RADIANS / 2)).toFixed(1)} ${(-CONE_PX * Math.sin(WALK_FOV_RADIANS / 2)).toFixed(1)}A${CONE_PX} ${CONE_PX} 0 0 1 ${(CONE_PX * Math.cos(WALK_FOV_RADIANS / 2)).toFixed(1)} ${(CONE_PX * Math.sin(WALK_FOV_RADIANS / 2)).toFixed(1)}Z`

function markerTransform(map: WalkMapLayout, { position, target }: CameraPose): string {
  const at = onMap(map, position.x, position.z)
  const degrees = (Math.atan2(target.z - position.z, target.x - position.x) * 180) / Math.PI
  return `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)}) rotate(${degrees.toFixed(1)})`
}

export function WalkMap({
  canvasRef,
  rendererRef,
  openingsRef,
  hidden,
  onStand,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  rendererRef: RefObject<RendererLike | null>
  openingsRef: RefObject<PlanOpenings | null>
  hidden: ReadonlySet<number> | null | undefined
  onStand: (x: number, z: number) => boolean
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const [map, setMap] = useState<WalkMapLayout | null>(null)
  const mapRef = useRef(map)
  mapRef.current = map
  const markerRef = useRef<SVGGElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let drawnFor: number | null = null
    const redraw = (feet: number) => {
      const renderer = rendererRef.current
      if (!renderer) return
      drawnFor = feet
      drawPlan(renderer, feet + CUT_ABOVE_FEET_METRES, hidden, openingsRef.current).then(
        (drawing) => alive && setMap(walkMapOf(drawing)),
        (error: unknown) => capturePosthogException(error, { source: 'ifc-viewer-walk-map' })
      )
    }
    const off = onCameraFrameOf(canvas, (frame) => {
      const shown = mapRef.current
      if (shown && markerRef.current) markerRef.current.setAttribute('transform', markerTransform(shown, frame))
      const feet = frame.position.y - EYE_HEIGHT_METRES
      if (drawnFor !== null && Math.abs(feet - drawnFor) <= REDRAW_AFTER_CLIMB_METRES) return
      clearTimeout(timer)
      timer = setTimeout(() => redraw(feet), SETTLE_MS)
    })
    return () => {
      alive = false
      clearTimeout(timer)
      off()
    }
  }, [canvasRef, rendererRef, openingsRef, hidden])

  useEffect(() => {
    const camera = rendererRef.current?.getCamera()
    if (map && camera && markerRef.current) {
      markerRef.current.setAttribute('transform', markerTransform(map, { position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }))
    }
  }, [map, rendererRef])

  if (!map) return null
  const walkTo = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    const at = offMap(map, event.clientX - rect.left, event.clientY - rect.top)
    onStand(at.x, at.z)
  }
  return (
    <button
      type="button"
      data-attr="model-walk-map"
      data-testid="model-walk-map"
      aria-label={t('viewer.walk.map')}
      title={t('viewer.walk.map')}
      onMouseDown={(event) => event.preventDefault()}
      onClick={walkTo}
      className="bg-popover rounded-surface contrast-more:border-foreground/40 absolute top-3 right-3 z-10 cursor-crosshair overflow-hidden border border-transparent shadow-md"
      style={{ width: map.width, height: map.height }}
    >
      <svg viewBox={`0 0 ${map.width} ${map.height}`} width={map.width} height={map.height} aria-hidden="true" className="block">
        <path d={map.fill} className="fill-foreground/25" fillRule="evenodd" />
        <path d={map.ink} className="stroke-foreground/80" fill="none" strokeWidth={0.75} strokeLinecap="round" />
        <g ref={markerRef}>
          <path d={CONE} className="fill-primary/25" />
          <circle r={3.5} className="fill-primary stroke-popover" strokeWidth={1.5} />
        </g>
      </svg>
    </button>
  )
}
