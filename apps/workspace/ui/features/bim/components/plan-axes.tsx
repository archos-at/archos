'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'

import { onCameraFrameOf } from '../lib/camera-frame'
import { visibleSegment, type AxisLine } from '../lib/plan-axes'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'

const BUBBLE_RADIUS = 10

/** The model's grid axes on the Grundriss, each tagged at both ends; a tag whose end is off screen waits at the edge. */
export function PlanAxes({ canvasRef, axes }: { canvasRef: RefObject<HTMLCanvasElement | null>; axes: readonly AxisLine[] }): JSX.Element | null {
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const svg = svgRef.current
    if (!canvas || !svg || axes.length === 0) return
    const lines = Array.from(svg.querySelectorAll<SVGLineElement>('[data-axis-line]'))
    const bubbles = Array.from(svg.querySelectorAll<SVGGElement>('[data-axis-bubble]'))
    return onCameraFrameOf(canvas, ({ project }) => {
      if (!project) return
      const width = canvas.clientWidth
      const span = freeSpanAround(canvas)
      const inset = BUBBLE_RADIUS + 4
      const rect = { left: span.from * width + inset, right: span.to * width - inset, top: inset, bottom: canvas.clientHeight - inset }
      axes.forEach((axis, index) => {
        const line = lines[index]
        const ends = [bubbles[index * 2], bubbles[index * 2 + 1]]
        const a = project(axis.start)
        const b = project(axis.end)
        const seen = a && b ? visibleSegment(a, b, rect) : null
        line?.setAttribute('display', seen ? 'inline' : 'none')
        ends.forEach((bubble) => bubble?.setAttribute('display', seen && axis.tag ? 'inline' : 'none'))
        if (!seen || !a || !b || !line) return
        const [from, to] = seen
        line.setAttribute('x1', String(from.x))
        line.setAttribute('y1', String(from.y))
        line.setAttribute('x2', String(to.x))
        line.setAttribute('y2', String(to.y))
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const ux = (b.x - a.x) / length
        const uy = (b.y - a.y) / length
        const outward = (point: { x: number; y: number }, exact: { x: number; y: number }, sign: number) =>
          point.x === exact.x && point.y === exact.y ? { x: point.x + sign * ux * BUBBLE_RADIUS, y: point.y + sign * uy * BUBBLE_RADIUS } : point
        const placed = [outward(from, a, -1), outward(to, b, 1)]
        ends.forEach((bubble, end) => bubble?.setAttribute('transform', `translate(${placed[end]!.x} ${placed[end]!.y})`))
      })
    })
  }, [canvasRef, axes])

  if (axes.length === 0) return null
  return (
    <svg
      ref={svgRef}
      data-testid="model-plan-grid"
      aria-hidden="true"
      className="text-foreground pointer-events-none absolute inset-0 size-full overflow-hidden select-none"
    >
      {axes.map((axis, index) => (
        <line key={`line-${index}`} data-axis-line display="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="14 4 2 4" />
      ))}
      {axes.flatMap((axis, index) =>
        [0, 1].map((end) => (
          <g key={`bubble-${index}-${end}`} data-axis-bubble display="none">
            <circle r={BUBBLE_RADIUS} className="fill-background" stroke="currentColor" strokeOpacity={0.6} strokeWidth={1} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={10} fill="currentColor" className="tabular-nums">
              {axis.tag}
            </text>
          </g>
        ))
      )}
    </svg>
  )
}
