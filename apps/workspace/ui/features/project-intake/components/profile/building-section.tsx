import type { JSX } from 'react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

export interface SectionFacts {
  storeys: number
  escapeLevel: number | null
  escapeText: string | null
  levelText: string | null
  groundText: string
  neighbours: 0 | 1 | 2
}

export const HIGH_RISE_LIMIT_M = 22
const MAX_DRAWN_STOREYS = 40
const WIDTH = 190
const BODY = { left: 34, right: 104, top: 12, ground: 148 }

/** The building as a section: its storeys, and the escape level as the floor of the topmost one. */
export function BuildingSection({ facts, label, className }: { facts: SectionFacts; label: string; className?: string }): JSX.Element | null {
  const hatch = `hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const storeys = Math.round(facts.storeys)
  if (storeys < 1 || storeys > MAX_DRAWN_STOREYS) return null
  const height = Math.min((BODY.ground - BODY.top) / storeys, 34)
  const top = BODY.ground - height * storeys
  const middle = (BODY.left + BODY.right) / 2
  const { escapeLevel } = facts
  const levelY = storeys > 1 ? top + height : BODY.ground
  const limitY =
    escapeLevel !== null && escapeLevel > HIGH_RISE_LIMIT_M
      ? BODY.ground - (HIGH_RISE_LIMIT_M / escapeLevel) * (BODY.ground - levelY)
      : null
  const neighbourTop = Math.min(BODY.ground - 20, top + (BODY.ground - top) * 0.3)
  return (
    <svg viewBox={`0 0 ${WIDTH} 160`} role="img" aria-label={label} className={cn('text-foreground', className)} fill="none" stroke="currentColor" data-testid="building-section">
      {facts.neighbours > 0 && <path d={`M18 ${BODY.ground}V${neighbourTop}H${BODY.left - 4}`} className="stroke-muted-foreground" strokeDasharray="3 3" />}
      {facts.neighbours > 1 && <path d={`M${BODY.right + 4} ${neighbourTop}H120V${BODY.ground}`} className="stroke-muted-foreground" strokeDasharray="3 3" />}
      <Hatch id={hatch} />
      <path d={`M${BODY.left - 4} ${top}h4V${BODY.ground}h-4zM${BODY.right} ${top}h4V${BODY.ground}h-4zM12 ${BODY.ground}H134v5H12z`} fill={`url(#${hatch})`} stroke="none" />
      <rect x={BODY.left} y={top} width={BODY.right - BODY.left} height={BODY.ground - top} strokeWidth="1.25" />
      <path d={`M${BODY.left - 4} ${BODY.ground}V${top}H${BODY.left}M${BODY.right} ${top}H${BODY.right + 4}V${BODY.ground}`} />
      {Array.from({ length: storeys }, (_, index) => {
        const floor = BODY.ground - index * height
        return (
          <g key={index}>
            {index > 0 && <path d={`M${BODY.left} ${floor}H${BODY.right}`} />}
            {height >= 9 && (
              <text x={middle} y={floor - height / 2 + 3} textAnchor="middle" className="fill-muted-foreground stroke-none text-[9px]">
                {index + 1}
              </text>
            )}
          </g>
        )
      })}
      <path d={`M8 ${BODY.ground}H138`} strokeWidth="1.5" />
      {limitY !== null && (
        <>
          <path d={`M${BODY.left - 8} ${limitY}H136`} className="stroke-muted-foreground" strokeDasharray="2 2" />
          <text x="140" y={limitY + 3} className="fill-muted-foreground stroke-none text-[9px]">
            {HIGH_RISE_LIMIT_M} m
          </text>
        </>
      )}
      {escapeLevel !== null && (
        <>
          <path d={`M${BODY.left} ${levelY}H132`} className="text-warning" stroke="currentColor" strokeWidth="1.5" />
          {levelY < BODY.ground && <path d={`M128 ${levelY}V${BODY.ground}M125 ${levelY + 3}l6 -6M125 ${BODY.ground + 3}l6 -6`} />}
          <text x="138" y={limitY !== null && limitY - levelY < 12 ? levelY - 3 : levelY + 3} className="fill-foreground stroke-none text-[10px] font-medium">
            {facts.escapeText}
          </text>
        </>
      )}
    </svg>
  )
}

function Hatch({ id }: { id: string }): JSX.Element {
  return (
    <defs>
      <pattern id={id} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 0V3" className="stroke-muted-foreground" strokeWidth="1" />
      </pattern>
    </defs>
  )
}

const SHEET = { left: 72, right: 200, top: 14, ground: 316 }

/** The same section as it stands on a plan sheet: storey dimensions on the left, level marks on the right. */
export function SheetSection({ facts, label, escapeLabel, className }: { facts: SectionFacts; label: string; escapeLabel: string; className?: string }): JSX.Element | null {
  const hatch = `hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const storeys = Math.round(facts.storeys)
  if (storeys < 1 || storeys > MAX_DRAWN_STOREYS) return null
  const height = Math.min((SHEET.ground - SHEET.top) / storeys, 64)
  const top = SHEET.ground - height * storeys
  const levelY = storeys > 1 ? top + height : SHEET.ground
  const neighbourTop = Math.min(SHEET.ground - 30, top + (SHEET.ground - top) * 0.28)
  const floors = Array.from({ length: storeys + 1 }, (_, index) => SHEET.ground - index * height)
  return (
    <svg viewBox="0 0 310 332" role="img" aria-label={label} className={cn('text-foreground', className)} fill="none" stroke="currentColor" data-testid="building-section">
      <Hatch id={hatch} />
      <path d={`M36 ${top}V${SHEET.ground}${floors.map((y) => `M33 ${y + 3}l6 -6`).join('')}`} />
      {facts.neighbours > 0 && <path d={`M46 ${SHEET.ground}V${neighbourTop}H${SHEET.left - 5}`} className="stroke-muted-foreground" strokeDasharray="4 3" />}
      {facts.neighbours > 1 && <path d={`M${SHEET.right + 5} ${neighbourTop}H226V${SHEET.ground}`} className="stroke-muted-foreground" strokeDasharray="4 3" />}
      <path
        d={`M${SHEET.left - 5} ${top}h5V${SHEET.ground}h-5zM${SHEET.right} ${top}h5V${SHEET.ground}h-5zM26 ${SHEET.ground}H296v5H26z`}
        fill={`url(#${hatch})`}
        stroke="none"
      />
      <path d={`M${SHEET.left - 5} ${SHEET.ground}V${top}H${SHEET.right + 5}V${SHEET.ground}M${SHEET.left} ${top}V${SHEET.ground}M${SHEET.right} ${top}V${SHEET.ground}`} />
      {floors.slice(0, -1).map((floor, index) => (
        <g key={floor}>
          {index > 0 && <path d={`M${SHEET.left} ${floor}H${SHEET.right}`} />}
          {height >= 11 && (
            <text x={(SHEET.left + SHEET.right) / 2} y={floor - height / 2 + 3.5} textAnchor="middle" className="fill-muted-foreground stroke-none text-[10px]">
              {index + 1}
            </text>
          )}
        </g>
      ))}
      <path d={`M24 ${SHEET.ground}H298`} strokeWidth="1.5" />
      {facts.levelText !== null && (
        <>
          <path d={`M${SHEET.right + 5} ${levelY}H246`} className="text-warning" stroke="currentColor" strokeWidth="1.25" />
          <path d={`M235 ${levelY - 6}h9l-4.5 6z`} className="text-warning" fill="currentColor" stroke="none" />
          <text x="251" y={levelY - 2} className="fill-foreground stroke-none text-[11px] font-medium">
            {facts.levelText}
          </text>
          <text x="251" y={levelY + 10} className="fill-muted-foreground stroke-none text-[10px]">
            {escapeLabel}
          </text>
        </>
      )}
      <path d={`M235 ${SHEET.ground - 7}h9l-4.5 6z`} className="stroke-muted-foreground" />
      <text x="251" y={SHEET.ground - 3} className="fill-muted-foreground stroke-none text-[10px]">
        {facts.groundText}
      </text>
    </svg>
  )
}
