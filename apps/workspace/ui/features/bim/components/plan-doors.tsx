'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'
import type { Line2D } from '@ifc-lite/drawing-2d'

import { capturePosthogException } from '@/lib/analytics/posthog'

import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { onCameraFrameOf, type CameraFrame } from '../lib/camera-frame'
import { drawDoorSwings } from '../lib/plan-drawing'
import type { PlanOpenings } from '../lib/plan-openings'

const SETTLE_MS = 150

export function doorSwingPath(lines: readonly Line2D[], cutMetres: number, project: NonNullable<CameraFrame['project']>): string {
  let path = ''
  for (const { start, end } of lines) {
    const a = project({ x: start.x, y: cutMetres, z: start.y })
    const b = project({ x: end.x, y: cutMetres, z: end.y })
    if (a && b) path += `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`
  }
  return path
}

/** Door leaves and swings on the Grundriss, drawn as a plan has them, over the cut the renderer shows. */
export function PlanDoors({
  canvasRef,
  rendererRef,
  openingsRef,
  ready,
  cutMetres,
  hidden,
  isolated,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  rendererRef: RefObject<RendererLike | null>
  openingsRef: RefObject<PlanOpenings | null>
  ready: boolean
  cutMetres: number | null
  hidden: ReadonlySet<number> | null | undefined
  isolated: ReadonlySet<number> | null | undefined
}): JSX.Element {
  const pathRef = useRef<SVGPathElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const renderer = rendererRef.current
    if (!canvas || !renderer || !ready || cutMetres === null) return
    let lines: Line2D[] = []
    let project: CameraFrame['project'] | undefined
    const draw = () => pathRef.current?.setAttribute('d', project ? doorSwingPath(lines, cutMetres, project) : '')
    let alive = true
    const timer = setTimeout(() => {
      drawDoorSwings(renderer, cutMetres, { hidden, isolated }, openingsRef.current).then(
        (drawn) => {
          if (!alive) return
          lines = drawn
          draw()
        },
        (error: unknown) => capturePosthogException(error, { source: 'ifc-viewer-plan-doors' })
      )
    }, SETTLE_MS)
    const off = onCameraFrameOf(canvas, (frame) => {
      project = frame.project
      draw()
    })
    return () => {
      alive = false
      clearTimeout(timer)
      off()
      pathRef.current?.setAttribute('d', '')
    }
  }, [canvasRef, rendererRef, openingsRef, ready, cutMetres, hidden, isolated])

  return (
    <svg data-testid="model-plan-doors" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-hidden">
      <path ref={pathRef} className="stroke-foreground/80" fill="none" strokeWidth={1} strokeLinecap="round" />
    </svg>
  )
}
