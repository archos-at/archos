'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'

import { useLocale } from '@/i18n'

import { onCameraFrameOf } from '../lib/camera-frame'
import { axesOnScreen, heightLabel, levelsOnScreen, looksLevel, type StoreyLevel } from '../lib/elevation-marks'
import type { AxisLine } from '../lib/plan-axes'
import { storeyBaseOf } from '../lib/render-frame'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'
import type { RendererLike } from './ifc-viewer-canvas-helpers'

const BUBBLE_RADIUS = 10
const LABEL_REACH = 112

interface ElevationMarksProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  rendererRef: RefObject<RendererLike | null>
  levels: readonly StoreyLevel[]
  axes: readonly AxisLine[]
}

const place = (element: Element | undefined, attributes: Record<string, number | string>) => {
  for (const [name, value] of Object.entries(attributes)) element?.setAttribute(name, String(value))
}

/** An elevation's storey levels, each with its height, and the grid axes it looks along. */
export function ElevationMarks({ canvasRef, rendererRef, levels, axes }: ElevationMarksProps): JSX.Element | null {
  const { locale } = useLocale()
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const svg = svgRef.current
    if (!canvas || !svg) return
    const levelMarks = Array.from(svg.querySelectorAll<SVGGElement>('[data-level-mark]'))
    const axisMarks = Array.from(svg.querySelectorAll<SVGGElement>('[data-axis-mark]'))
    return onCameraFrameOf(canvas, (frame) => {
      const renderer = rendererRef.current
      const box = renderer?.getModelBounds()
      const { project } = frame
      const shown = Boolean(project && box && renderer && looksLevel(frame))
      svg.setAttribute('display', shown ? 'inline' : 'none')
      if (!shown || !project || !box || !renderer) return
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const span = freeSpanAround(canvas)
      const left = span.from * width + 8
      const right = span.to * width - 8
      const base = storeyBaseOf(renderer)
      levels.forEach((level, index) => {
        const mark = levelMarks[index]
        const seen = levelsOnScreen([level], base, box, project, locale)[0]
        const inside = seen && seen.y > 0 && seen.y < height && seen.right > left && seen.left < right
        mark?.setAttribute('display', inside ? 'inline' : 'none')
        if (!seen || !inside || !mark) return
        const end = Math.min(seen.right + LABEL_REACH, right)
        place(mark, { transform: `translate(0 ${seen.y})` })
        place(mark.querySelector('line') ?? undefined, { x1: Math.max(seen.left - 24, left), x2: end })
        place(mark.querySelector('[data-level-height]') ?? undefined, { x: end })
        place(mark.querySelector('[data-level-name]') ?? undefined, { x: end })
      })
      axes.forEach((axis, index) => {
        const mark = axisMarks[index]
        const seen = axesOnScreen([axis], box, project)[0]
        const inside = seen && seen.x > left && seen.x < right
        mark?.setAttribute('display', inside && axis.tag ? 'inline' : 'none')
        if (!seen || !inside || !mark) return
        const top = Math.max(seen.top - 16, 2 * BUBBLE_RADIUS + 6)
        place(mark, { transform: `translate(${seen.x} 0)` })
        place(mark.querySelector('line') ?? undefined, { y1: top, y2: Math.min(seen.bottom + 16, height) })
        place(mark.querySelector('[data-axis-bubble]') ?? undefined, { transform: `translate(0 ${top - BUBBLE_RADIUS})` })
      })
    })
  }, [canvasRef, rendererRef, levels, axes, locale])

  if (levels.length === 0 && axes.length === 0) return null
  return (
    <svg
      ref={svgRef}
      data-testid="model-elevation-marks"
      aria-hidden="true"
      display="none"
      className="text-foreground pointer-events-none absolute inset-0 size-full overflow-hidden select-none"
    >
      {axes.map((axis, index) => (
        <g key={`axis-${index}`} data-axis-mark display="none">
          <line stroke="currentColor" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="14 4 2 4" />
          <g data-axis-bubble>
            <circle r={BUBBLE_RADIUS} className="fill-background" stroke="currentColor" strokeOpacity={0.6} strokeWidth={1} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={10} fill="currentColor" className="tabular-nums">
              {axis.tag}
            </text>
          </g>
        </g>
      ))}
      {levels.map((level, index) => (
        <g key={`level-${index}`} data-level-mark display="none">
          <line stroke="currentColor" strokeOpacity={0.45} strokeWidth={1} strokeDasharray="14 4 2 4" />
          <text data-level-height y={-5} textAnchor="end" fontSize={11} fill="currentColor" className="font-medium tabular-nums">
            {level.elevation === null ? '' : heightLabel(level.elevation, locale)}
          </text>
          <text data-level-name y={14} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.6}>
            {level.name}
          </text>
        </g>
      ))}
    </svg>
  )
}
