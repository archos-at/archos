import { byImportance, type CompareBox, type CompareMove, type CompareOpening, type CompareShift, type CompareTriage } from '@/lib/documents/revision-compare-types'
import type { CompareRegion } from '../types'
import type { NumberedRegion, PageAnswer } from './regions'

export interface OpeningFinding {
  key: string
  opening: CompareOpening
}

export interface MoveFinding {
  key: string
  move: CompareMove
}

export interface PlanFindings {
  pages: number
  openings: { apart: OpeningFinding[]; matched: OpeningFinding[] }
  moves: MoveFinding[]
}

export const NO_FINDINGS: PlanFindings = { pages: 0, openings: { apart: [], matched: [] }, moves: [] }

export function findingsOf(answers: ReadonlyMap<number, PageAnswer>): PlanFindings {
  const pages = [...answers.keys()].sort((a, b) => a - b)
  const openings = pages.flatMap((page) =>
    (answers.get(page)?.openings ?? []).map((opening, index) => ({ key: `opening-${page}-${index}`, opening: { ...opening, page } })),
  )
  const moves = pages.flatMap((page) =>
    (answers.get(page)?.moves ?? []).map((move, index) => ({ key: `move-${page}-${index}`, move: { ...move, page } })),
  )
  if (openings.length === 0 && moves.length === 0) return NO_FINDINGS
  return {
    pages: new Set([...openings.map((found) => found.opening.page), ...moves.map((found) => found.move.page)]).size,
    openings: {
      apart: openings.filter((found) => found.opening.counterpart === 'wall'),
      matched: openings.filter((found) => found.opening.counterpart === 'opening'),
    },
    moves,
  }
}

export const findingCount = (findings: PlanFindings): number =>
  findings.openings.apart.length + findings.openings.matched.length + findings.moves.length

const NOTICED = 0.5

export type Direction = 'right' | 'left' | 'down' | 'up'

export interface ShiftPart {
  direction: Direction
  value: number
}

/** Each axis the piece went along, in the unit given; an axis under half a millimetre on the sheet is no direction. */
export function shiftParts(move: Pick<CompareMove, 'shift_mm' | 'shift_m'>): { unit: 'm' | 'mm'; parts: ShiftPart[] } {
  const shift: CompareShift = move.shift_m ?? move.shift_mm
  const axes: Array<[number, number, Direction, Direction]> = [
    [shift.x, move.shift_mm.x, 'right', 'left'],
    [shift.y, move.shift_mm.y, 'down', 'up'],
  ]
  return {
    unit: move.shift_m ? 'm' : 'mm',
    parts: axes
      .filter(([, onSheet]) => Math.abs(onSheet) >= NOTICED)
      .map(([value, , ahead, back]) => ({ direction: value > 0 ? ahead : back, value: Math.abs(value) })),
  }
}

const meets = (a: CompareBox, b: CompareBox): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

/** What moved, as the decision model named the marked place at its old or new place; null when no such place says. */
export function movedKind(move: CompareMove, regions: readonly CompareRegion[]): CompareTriage['kind'] | null {
  const named = regions.filter(
    (region) => region.page === move.page && region.triage && (meets(region, move.before) || meets(region, move.after)),
  )
  return byImportance(named)[0]?.triage?.kind ?? null
}

export interface HeldMoves {
  held: ReadonlyMap<number, MoveFinding[]>
  loose: MoveFinding[]
}

export function heldMoves(moves: readonly MoveFinding[], regions: readonly NumberedRegion[]): HeldMoves {
  const held = new Map<number, MoveFinding[]>()
  const loose: MoveFinding[] = []
  for (const found of moves) {
    const { move } = found
    const meeting = regions.filter(
      ({ region }) => region.page === move.page && (meets(region, move.before) || meets(region, move.after)),
    )
    const holder = byImportance(meeting.map((entry) => ({ ...entry, triage: entry.region.triage })))[0]
    if (holder) held.set(holder.number, [...(held.get(holder.number) ?? []), found])
    else loose.push(found)
  }
  return { held, loose }
}

export const centre = (box: CompareBox): { x: number; y: number } => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })
