import type { CSSProperties, JSX } from 'react'

import { cn } from '@/lib/utils'
import drawing from './house-drawing.generated.json'

/** How far the house is built: the plot, its ground floor, its upper floor, and lived in. */
export const HOUSE_STAGES = ['plot', 'groundFloor', 'upperFloor', 'livedIn'] as const
export type HouseStage = (typeof HOUSE_STAGES)[number]

/** When each part of the drawing is drawn, in the order the parts lie over each other. */
const PART_STAGES: readonly HouseStage[] = [
  'livedIn', // the shadow
  'plot', // trees behind the house
  'plot',
  'groundFloor',
  'upperFloor', // the columns that carry it
  'upperFloor',
  'groundFloor', // the terrace
  'livedIn', // somebody under the upper floor
  'upperFloor',
  'livedIn', // the railing
  'livedIn', // somebody on the terrace
  'plot', // trees in front
  'plot',
]

interface Line {
  pen: string
  d: string
}

interface TimedPart {
  stage: HouseStage
  faces: { d: string; shade: number }[]
  lines: (Line & { at: number })[]
  at: number
}

function timed(): TimedPart[] {
  const parts = [{ stage: 'plot' as HouseStage, faces: [], lines: drawing.site }, ...drawing.parts.map((part, i) => ({ ...part, stage: PART_STAGES[i] ?? 'livedIn' }))]
  const total = (stage: HouseStage): number => parts.reduce((sum, part) => sum + (part.stage === stage ? part.lines.length : 0), 0)
  const drawn = new Map<HouseStage, number>()
  return parts.map(({ stage, faces, lines }) => {
    const before = drawn.get(stage) ?? 0
    drawn.set(stage, before + lines.length)
    const at = (line: number): number => Math.round((100 * (before + line)) / total(stage)) / 100
    return { stage, faces, at: at(0), lines: lines.map((line, i) => ({ ...line, at: at(i) })) }
  })
}

const PARTS = timed()
const when = (at: number): CSSProperties => ({ '--at': at }) as CSSProperties

/** The house of the website, drawn line by line up to a stage; a later stage goes on from what stands. */
export function HouseDrawing({ stage, className }: { stage: HouseStage; className?: string }): JSX.Element {
  const reached = HOUSE_STAGES.indexOf(stage)
  return (
    <svg viewBox={drawing.viewBox} aria-hidden="true" focusable="false" className={cn('line-drawing', className)} data-testid="house-drawing" data-stage={stage}>
      {PARTS.map((part, i) => (
        <g key={i} className={HOUSE_STAGES.indexOf(part.stage) <= reached ? 'is-drawn' : undefined}>
          {part.faces.map(({ d, shade }) => (
            <g key={d} className="face" style={when(part.at)}>
              <path className="paper" d={d} />
              {shade > 0 && <path className="shade" d={d} fillOpacity={shade} />}
            </g>
          ))}
          {part.lines.map(({ pen, d, at }) => (
            <path key={d} className={`pen pen-${pen}`} pathLength={1} d={d} style={when(at)} />
          ))}
        </g>
      ))}
    </svg>
  )
}
