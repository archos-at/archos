'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'
import type { Line2D } from '@ifc-lite/drawing-2d'

import { onCameraFrameOf, type CameraFrame } from '../lib/camera-frame'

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
  lines,
  cutMetres,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  lines: readonly Line2D[]
  cutMetres: number | null
}): JSX.Element {
  const pathRef = useRef<SVGPathElement | null>(null)
  const projectRef = useRef<CameraFrame['project']>(undefined)

  useEffect(() => {
    const canvas = canvasRef.current
    const draw = () => pathRef.current?.setAttribute('d', projectRef.current && cutMetres !== null ? doorSwingPath(lines, cutMetres, projectRef.current) : '')
    draw()
    if (!canvas) return
    return onCameraFrameOf(canvas, (frame) => {
      projectRef.current = frame.project
      draw()
    })
  }, [canvasRef, lines, cutMetres])

  return (
    <svg data-testid="model-plan-doors" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-hidden">
      <path ref={pathRef} className="stroke-foreground/80" fill="none" strokeWidth={1} strokeLinecap="round" />
    </svg>
  )
}
