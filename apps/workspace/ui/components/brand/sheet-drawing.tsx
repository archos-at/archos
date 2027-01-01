import type { JSX } from 'react'

import drawing from './sheet-drawings.generated.json'

/** One of the website's document sheets, standing still: it says what a step is about, so it does not ask to be watched. */
export function SheetDrawing({ kind }: { kind: keyof typeof drawing.sheets }): JSX.Element {
  const { paper, lines } = drawing.sheets[kind]
  return (
    <svg viewBox={drawing.viewBox} aria-hidden="true" focusable="false" className="line-drawing is-still" data-testid={`sheet-drawing-${kind}`}>
      <path className="paper" d={paper} />
      {lines.map(({ pen, d }) => (
        <path key={d} className={`pen pen-${pen}`} d={d} />
      ))}
    </svg>
  )
}
