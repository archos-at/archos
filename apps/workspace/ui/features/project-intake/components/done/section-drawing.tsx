import type { JSX } from 'react'

const TOP = 14
const GROUND = 226
const LEFT = 70
const RIGHT = 200
const MOST_LINES = 12

/** A schematic section: the storeys above ground, and the escape level on the floor of the topmost one. */
export function SectionDrawing({
  storeys,
  escapeLevel,
  escapeLabel,
  groundLabel,
  label,
}: {
  storeys: number
  escapeLevel: string | null
  escapeLabel: string
  groundLabel: string
  label: string
}): JSX.Element {
  const step = (GROUND - TOP) / storeys
  const floors = Array.from({ length: storeys }, (_, index) => GROUND - index * step)
  const numbered = storeys <= MOST_LINES
  const topFloor = GROUND - (storeys - 1) * step
  return (
    <svg viewBox="0 0 330 244" role="img" aria-label={label} className="mx-auto mt-2 min-h-0 w-full max-w-[420px] flex-1" data-testid="setup-done-section">
      <g fill="none" stroke="currentColor" strokeWidth="1.25">
        <rect x={LEFT} y={TOP} width={RIGHT - LEFT} height={GROUND - TOP} strokeWidth="2.5" />
        {floors.slice(1).map((y) => (
          <line key={y} x1={LEFT} x2={RIGHT} y1={y} y2={y} />
        ))}
        <line x1="24" x2="306" y1={GROUND} y2={GROUND} strokeWidth="2" />
      </g>
      {numbered && (
        <g className="fill-muted-foreground" fontSize="11" textAnchor="middle">
          {floors.map((y, index) => (
            <text key={y} x={(LEFT + RIGHT) / 2} y={y - step / 2 + 4}>
              {index + 1}
            </text>
          ))}
        </g>
      )}
      {escapeLevel && storeys > 1 && (
        <g>
          <line x1={RIGHT} x2="236" y1={topFloor} y2={topFloor} className="text-warning" stroke="currentColor" strokeWidth="1.5" />
          <path d={`M224 ${topFloor - 7}h10l-5 7z`} className="text-warning" fill="currentColor" />
          <text x="241" y={topFloor - 2} fontSize="12" fontWeight="600" fill="currentColor">
            {escapeLevel}
          </text>
          <text x="241" y={topFloor + 12} fontSize="10.5" className="fill-muted-foreground">
            {escapeLabel}
          </text>
        </g>
      )}
      <text x="241" y={GROUND - 5} fontSize="11" className="fill-muted-foreground">
        {groundLabel}
      </text>
    </svg>
  )
}
