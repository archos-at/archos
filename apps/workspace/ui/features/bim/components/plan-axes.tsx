'use client'

import { useEffect, useMemo, useRef, type JSX, type RefObject } from 'react'

import { useLocale } from '@/i18n'

import { onCameraFrameOf } from '../lib/camera-frame'
import { axisSpacings, hiddenBehind, visibleSegment, type AxisLine } from '../lib/plan-axes'
import { formatMetresIn } from '../lib/format-value'
import { looksLevel } from '../lib/elevation-marks'
import type { Vec3 } from '../lib/viewpoint'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'
import type { IfcViewerFrame } from '../hooks/use-ifc-viewer-frame'

const BUBBLE_RADIUS = 10
const SETTLE_MS = 160
const SPACING_MIN_PX = 44
const SPACING_INSET_PX = 12

/** The model's grid axes, each tagged at both ends; on the Grundriss a tag whose end is off screen waits at the edge, elsewhere it has no line to wait on. */
interface PlanAxesProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  axes: readonly AxisLine[]
  bubblesOnly?: boolean
  raycastAt?: IfcViewerFrame['raycastAt']
}

export function PlanAxes({ canvasRef, axes, bubblesOnly = false, raycastAt }: PlanAxesProps): JSX.Element | null {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const { locale } = useLocale()
  const spacings = useMemo(() => (bubblesOnly ? [] : axisSpacings(axes)), [axes, bubblesOnly])

  useEffect(() => {
    const canvas = canvasRef.current
    const svg = svgRef.current
    if (!canvas || !svg || axes.length === 0) return
    const lines = Array.from(svg.querySelectorAll<SVGLineElement>('[data-axis-line]'))
    const bubbles = Array.from(svg.querySelectorAll<SVGGElement>('[data-axis-bubble]'))
    const labels = Array.from(svg.querySelectorAll<SVGTextElement>('[data-axis-spacing]'))
    let settle: ReturnType<typeof setTimeout> | undefined
    const stop = onCameraFrameOf(canvas, (frame) => {
      const { project } = frame
      if (!project) return
      const anchors: { bubble: SVGGElement; point: Vec3; at: { x: number; y: number } }[] = []
      const level = bubblesOnly && looksLevel(frame)
      const width = canvas.clientWidth
      const span = freeSpanAround(canvas)
      const inset = BUBBLE_RADIUS + 4
      const rect = { left: span.from * width + inset, right: span.to * width - inset, top: inset, bottom: canvas.clientHeight - inset }
      axes.forEach((axis, index) => {
        const line = lines[index]
        const ends = [bubbles[index * 2], bubbles[index * 2 + 1]]
        const a = project(axis.start)
        const b = project(axis.end)
        const seen = a && b && !level ? visibleSegment(a, b, rect) : null
        line?.setAttribute('display', seen && !bubblesOnly ? 'inline' : 'none')
        ends.forEach((bubble) => bubble?.setAttribute('display', seen && axis.tag ? 'inline' : 'none'))
        if (!seen || !a || !b) return
        const [from, to] = seen
        line?.setAttribute('x1', String(from.x))
        line?.setAttribute('y1', String(from.y))
        line?.setAttribute('x2', String(to.x))
        line?.setAttribute('y2', String(to.y))
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const ux = (b.x - a.x) / length
        const uy = (b.y - a.y) / length
        const outward = (point: { x: number; y: number }, exact: { x: number; y: number }, sign: number) =>
          point.x === exact.x && point.y === exact.y ? { x: point.x + sign * ux * BUBBLE_RADIUS, y: point.y + sign * uy * BUBBLE_RADIUS } : point
        const placed = [outward(from, a, -1), outward(to, b, 1)]
        ends.forEach((bubble, end) => bubble?.setAttribute('transform', `translate(${placed[end]!.x} ${placed[end]!.y})`))
        const exact = [from.x === a.x && from.y === a.y, to.x === b.x && to.y === b.y]
        if (bubblesOnly) ends.forEach((bubble, end) => !exact[end] && bubble?.setAttribute('display', 'none'))
        ends.forEach((bubble, end) => {
          if (bubble && exact[end]) anchors.push({ bubble, point: end ? axis.end : axis.start, at: end ? b : a })
          else bubble?.removeAttribute('opacity')
        })
      })
      spacings.forEach((spacing, index) => {
        const label = labels[index]
        const at = project(spacing.at)
        const toward = project(spacing.inward)
        const fits = (frame.pixelsPerMetre ?? 0) * spacing.metres >= SPACING_MIN_PX
        const inside = at && at.x > rect.left && at.x < rect.right && at.y > rect.top && at.y < rect.bottom
        label?.setAttribute('display', at && toward && fits && inside ? 'inline' : 'none')
        if (!label || !at || !toward) return
        const reach = Math.hypot(toward.x - at.x, toward.y - at.y) || 1
        label.setAttribute('x', String(at.x + ((toward.x - at.x) / reach) * SPACING_INSET_PX))
        label.setAttribute('y', String(at.y + ((toward.y - at.y) / reach) * SPACING_INSET_PX))
      })
      clearTimeout(settle)
      if (raycastAt) settle = setTimeout(() => {
        const stage = canvas.getBoundingClientRect()
        anchors.forEach(({ bubble, point, at }) => {
          const hit = raycastAt(stage.left + at.x, stage.top + at.y)?.intersection.point ?? null
          bubble.setAttribute('opacity', hiddenBehind(frame.position, point, hit) ? '0.25' : '1')
        })
      }, SETTLE_MS)
    })
    return () => {
      clearTimeout(settle)
      stop()
    }
  }, [canvasRef, axes, bubblesOnly, raycastAt, spacings])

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
      {spacings.map((spacing, index) => (
        <text
          key={`spacing-${index}`}
          data-axis-spacing
          display="none"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={10}
          fill="currentColor"
          fillOpacity={0.75}
          paintOrder="stroke"
          strokeWidth={3}
          strokeLinejoin="round"
          className="stroke-background tabular-nums"
        >
          {formatMetresIn(spacing.metres, locale)}
        </text>
      ))}
    </svg>
  )
}
