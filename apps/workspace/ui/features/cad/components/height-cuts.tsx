'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { useElementWords } from '../hooks/use-element-words'
import { edgesOf, type Edge, type HeightChange } from '../lib/heights'
import type { Rise } from '../lib/plan-shapes'

const WIDTH = 276
const TALL = 132
const MARGIN = 10
const SHOWN = 2
const NARROWEST = 16
const WIDEST = 64
const BESIDE = 9
const LINE = 15
const TEXT_DROP = 4
const WALL = 10
const STOREY = 3
const OPENINGS: ReadonlySet<string> = new Set(['Door', 'Window'])

/** An element seen from the side between its floor and the next, where it stood until now and where it will. */
export function HeightCuts({ changes }: { changes: readonly HeightChange[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { locale } = useLocale()
  if (changes.length === 0) return null
  const shown = changes.slice(0, SHOWN)
  const rest = changes.slice(SHOWN).reduce((sum, { elements }) => sum + elements, 0)
  const rises = shown.flatMap(({ was, becomes }) => [was, becomes])
  const storeys = shown.map(({ storey }) => storey ?? STOREY)
  const low = Math.min(0, ...rises.map(({ base }) => base))
  const high = Math.max(...storeys, ...rises.map(({ base, height }) => base + height))
  const scale = TALL / (high - low)
  const at = (level: number): number => MARGIN + (high - level) * scale
  const column = WIDTH / shown.length
  const went = ({ before: from, after: to }: Edge, isShort = false): string => {
    const { before, after } = words.pair(from, to, 'height')
    return isShort ? after : `${before} → ${after}`
  }
  const told = (change: HeightChange): string => {
    const { lower, upper } = edgesOf(change)
    return [
      words.count(change.type, change.elements),
      lower && t('plan.heights.lower', { went: went(lower) }),
      upper && t('plan.heights.upper', { went: went(upper) }),
    ]
      .filter(Boolean)
      .join(', ')
  }
  return (
    <div className="mx-auto flex w-full max-w-[17.25rem] flex-col gap-1 text-xs" data-testid="cad-height-cuts">
      <svg viewBox={`0 0 ${WIDTH} ${TALL + 2 * MARGIN}`} className="block h-auto w-full" role="img" aria-label={shown.map(told).join('. ')}>
        {shown.map((change, index) => (
          <g key={index} transform={`translate(${index * column} 0)`}>
            <Cut change={change} at={at} scale={scale} width={column - (shown.length > 1 ? BESIDE : 0)} went={(edge) => went(edge, shown.length > 1)} />
          </g>
        ))}
      </svg>
      <div className="flex" aria-hidden>
        {shown.map(({ type, elements }, index) => (
          <p key={index} className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
            {words.count(type, elements)}
          </p>
        ))}
      </div>
      <p className="text-muted-foreground text-pretty">
        {[t('plan.heights.from'), rest > 0 && t('plan.heights.more', { count: rest, shown: formatCount(rest, locale) })].filter(Boolean).join(' ')}
      </p>
    </div>
  )
}

function Cut({
  change,
  at,
  scale,
  width,
  went,
}: {
  change: HeightChange
  at: (level: number) => number
  scale: number
  width: number
  went: (edge: Edge) => string
}): JSX.Element {
  const { was, becomes, type, storey } = change
  const wide = Math.min(WIDEST, width / 3, Math.max(NARROWEST, change.width * scale))
  const isOpening = OPENINGS.has(type)
  const ceiling = at(storey ?? STOREY)
  const { lower, upper } = edgesOf(change)
  const box = ({ base, height }: Rise): { x: number; y: number; width: number; height: number } => ({
    x: WALL,
    y: at(base + height),
    width: wide,
    height: Math.max(height * scale, 1),
  })
  const upperAt = upper ? at(upper.after) : 0
  const lowerAt = lower ? at(lower.after) : 0
  const apart = upper && lower ? Math.max(0, LINE - (lowerAt - upperAt)) / 2 : 0
  const textAt = WALL + wide + WALL + BESIDE
  return (
    <>
      <g className="text-muted-foreground" stroke="currentColor">
        {isOpening && <rect x={0} y={ceiling} width={wide + 2 * WALL} height={at(0) - ceiling} fill="currentColor" fillOpacity="0.1" stroke="none" />}
        <line x1={0} x2={width} y1={at(0)} y2={at(0)} strokeWidth="1.5" />
        {storey !== null && <line x1={0} x2={width} y1={ceiling} y2={ceiling} strokeWidth="1" strokeOpacity="0.5" />}
      </g>
      <rect {...box(becomes)} className="text-info" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.5" />
      <rect {...box(was)} className="text-(--data-series-4)" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" />
      <g fill="currentColor" fontSize="12" className="font-medium tabular-nums">
        {upper && <text x={textAt} y={upperAt - apart + TEXT_DROP}>{went(upper)}</text>}
        {lower && <text x={textAt} y={lowerAt + apart + TEXT_DROP}>{went(lower)}</text>}
      </g>
    </>
  )
}
