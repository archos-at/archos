'use client'

import type { JSX } from 'react'
import { useId } from 'react'
import type { CompareBox } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import { centre } from './lib/findings'
import { regionToPixels } from './lib/regions'
import type { PageSize } from './types'

export interface PlacedMove {
  key: string
  before: CompareBox
  after: CompareBox
  label: string
}

export interface StageFindings {
  moves: readonly PlacedMove[]
  opening: { key: string; box: CompareBox; label: string; apart: boolean } | null
  shown: string | null
}

const SMALLEST = 0.012

const visible = (box: CompareBox): CompareBox => {
  const w = Math.max(box.w, SMALLEST)
  const h = Math.max(box.h, SMALLEST)
  return { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h }
}

export function FindingPlaces({ findings, size }: { findings: StageFindings | null | undefined; size: PageSize }): JSX.Element | null {
  const arrowId = useId()
  if (!findings || (findings.moves.length === 0 && !findings.opening)) return null
  const { opening, shown } = findings
  const point = (box: CompareBox): { x: number; y: number } => {
    const at = centre(box)
    return { x: at.x * size.width, y: at.y * size.height }
  }
  const openingBox = opening ? regionToPixels(visible(opening.box), size) : null
  return (
    <>
      {findings.moves.length > 0 && (
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[4] overflow-visible"
          width={size.width}
          height={size.height}
          data-testid="compare-move-arrows"
        >
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="var(--compare-paper-ink)" />
            </marker>
          </defs>
          {findings.moves.map((move) => {
            const from = point(move.before)
            const to = point(move.after)
            const before = regionToPixels(move.before, size)
            const lit = shown === move.key
            return (
              <g key={move.key} data-finding={move.key} data-testid="compare-move-arrow" className={cn(shown !== null && !lit && 'opacity-50')}>
                <rect
                  x={before.left}
                  y={before.top}
                  width={before.width}
                  height={before.height}
                  fill="none"
                  stroke="var(--compare-paper-ink)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--compare-paper)" strokeWidth={lit ? 6 : 4} strokeLinecap="round" />
                <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--compare-paper-ink)" strokeWidth={lit ? 2.5 : 1.5} markerEnd={`url(#${arrowId})`} />
              </g>
            )
          })}
        </svg>
      )}
      {findings.moves.map((move) => {
        const after = regionToPixels(visible(move.after), size)
        return (
          <div
            key={move.key}
            role="img"
            aria-label={move.label}
            data-testid="compare-finding-place"
            data-finding={move.key}
            className={cn(
              'pointer-events-none absolute z-[4] rounded-control border-[var(--compare-paper-ink)] shadow-[0_0_0_2px_var(--compare-paper)]',
              shown === move.key ? 'border-2' : 'border',
            )}
            style={{ left: after.left, top: after.top, width: after.width, height: after.height }}
          />
        )
      })}
      {opening && openingBox && (
        <div
          role="img"
          aria-label={opening.label}
          data-testid="compare-finding-place"
          data-finding={opening.key}
          className={cn(
            'pointer-events-none absolute z-[4] rounded-control border-2 border-[var(--compare-paper-ink)]',
            opening.apart
              ? 'bg-[var(--compare-mark-fill-active)] shadow-[0_0_0_2px_var(--compare-paper),0_0_0_5px_var(--compare-mark)]'
              : 'shadow-[0_0_0_2px_var(--compare-paper),0_0_0_5px_var(--compare-paper-ink)]',
          )}
          style={{ left: openingBox.left, top: openingBox.top, width: openingBox.width, height: openingBox.height }}
        />
      )}
    </>
  )
}
