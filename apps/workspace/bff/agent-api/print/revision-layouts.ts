import { isRecord } from '../json-record'
import type { Row } from './cell'
import { type Chosen, column } from './layout'
import { recordsIn } from './table'
import { NO_VISIBLE_CHANGE } from '@/lib/documents/revision-compare-types'

function distance(shift: unknown, unit: string): string | null {
  if (!isRecord(shift) || typeof shift.x !== 'number' || typeof shift.y !== 'number') return null
  return `${Number(Math.hypot(shift.x, shift.y).toFixed(unit === 'm' ? 2 : 0))} ${unit}`
}

const moveSaid = (move: Row): string => {
  const by = distance(move.shift_m, 'm') ?? `${distance(move.shift_mm, 'mm')} on the sheet`
  return `page ${String(move.page)} by ${by}`
}

export function movedLine(moves: unknown): string | null {
  const held = Array.isArray(moves) ? recordsIn(moves) : []
  if (held.length === 0) return null
  return `Moved: ${held.length} ${held.length === 1 ? 'part' : 'parts'} (${held.map(moveSaid).join(', ')}); where is in moves.`
}

export const revisionCompare: Chosen = (body) => {
  const moved = movedLine(body.moves)
  if (moved === null) return null
  const columns = Object.keys(body).map((key) =>
    column(key, key, () => (key === 'summary' && Array.isArray(body.summary) ? body.summary.filter((line) => line !== NO_VISIBLE_CHANGE) : body[key])),
  )
  return { noun: 'comparisons', record: true, rows: [body], columns, head: [moved] }
}
