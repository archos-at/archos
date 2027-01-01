import type { CSSProperties, JSX } from 'react'

import { cn } from '@/lib/utils'
import drawing from './sheet-drawings.generated.json'

export type SheetDrawingKind = keyof typeof drawing.sheets

/** One of the website's document sheets, drawn once as it arrives; `turn` is its place in a row that is drawn in order. */
export function SheetDrawing({ kind, turn = 0, className }: { kind: SheetDrawingKind; turn?: number; className?: string }): JSX.Element {
  const { paper, lines } = drawing.sheets[kind]
  return (
    <svg
      viewBox={drawing.viewBox}
      aria-hidden="true"
      focusable="false"
      className={cn('line-drawing', className)}
      style={{ '--turn': turn } as CSSProperties}
      data-testid={`sheet-drawing-${kind}`}
    >
      <g className="is-drawn">
        <path className="face paper" d={paper} style={{ '--at': 0 } as CSSProperties} />
        {lines.map(({ pen, d }, i) => (
          <path key={d} className={`pen pen-${pen}`} pathLength={1} d={d} style={{ '--at': Math.round((100 * i) / lines.length) / 100 } as CSSProperties} />
        ))}
      </g>
    </svg>
  )
}
