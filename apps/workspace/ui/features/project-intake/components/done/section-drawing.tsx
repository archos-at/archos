import type { CSSProperties, JSX } from 'react'

const TOP = 14
const GROUND = 226
const LEFT = 70
const RIGHT = 200
const MOST_LINES = 12

const when = (at: number): CSSProperties => ({ '--at': at }) as CSSProperties

/** A schematic section, drawn from the ground up: the storeys above ground, and the escape level on the floor of the topmost one. */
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
    <svg viewBox="0 0 330 244" role="img" aria-label={label} className="line-drawing mx-auto mt-2 min-h-0 w-full max-w-[420px] flex-1" data-testid="setup-done-section">
      <g className="is-drawn">
        <path className="pen stroke-2" pathLength={1} d={`M24 ${GROUND}H306`} style={when(0)} />
        {[LEFT, RIGHT].map((x) => (
          <path key={x} className="pen stroke-[2.5]" pathLength={1} d={`M${x} ${GROUND}V${TOP}`} style={when(0.2)} />
        ))}
        {floors.slice(1).map((y, index) => (
          <path key={y} className="pen" pathLength={1} d={`M${LEFT} ${y}H${RIGHT}`} style={when(0.2 + (0.6 * (index + 1)) / storeys)} />
        ))}
        <path className="pen stroke-[2.5]" pathLength={1} d={`M${LEFT} ${TOP}H${RIGHT}`} style={when(0.8)} />
        {numbered && (
          <g className="fill-muted-foreground" fontSize="11" textAnchor="middle">
            {floors.map((y, index) => (
              <text key={y} className="face" x={(LEFT + RIGHT) / 2} y={y - step / 2 + 4} style={when(0.2 + (0.6 * index) / storeys)}>
                {index + 1}
              </text>
            ))}
          </g>
        )}
        {escapeLevel && storeys > 1 && (
          <g className="face text-warning" style={when(1)}>
            <line x1={RIGHT} x2="236" y1={topFloor} y2={topFloor} stroke="currentColor" strokeWidth="1.5" />
            <path d={`M224 ${topFloor - 7}h10l-5 7z`} fill="currentColor" />
            <text x="241" y={topFloor - 2} fontSize="12" fontWeight="600" className="fill-foreground">
              {escapeLevel}
            </text>
            <text x="241" y={topFloor + 12} fontSize="10.5" className="fill-muted-foreground">
              {escapeLabel}
            </text>
          </g>
        )}
        <text x="241" y={GROUND - 5} fontSize="11" className="face fill-muted-foreground" style={when(0)}>
          {groundLabel}
        </text>
      </g>
    </svg>
  )
}
