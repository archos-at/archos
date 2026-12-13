import type { ChangedFigure, RevisionChangeKind, ShareBox } from '@/lib/db/schema/revision-changes'
import { changeKindOf, itemBoxOf } from '@/lib/drawing-reviews/change-items'
import type { ChangeFacts } from './item-facts'
import type { KeptReading, PagePoint } from './measure-shapes'
import { MAX_ANNOTATION_BODY } from './types'

const MIN_SHARE = 0.01
const MAX_WORDS = 400
const SAME_PLACE = 1e-6

export interface PlacedRow {
  shape: string
  x: number
  y: number
  w: number | null
  h: number | null
  points: PagePoint[] | null
}

export interface ChangeRow extends PlacedRow {
  body: string
  change: ChangeFacts | null
  foundIn: string | null
  foundAt: number | null
}

export interface MovedChange {
  comparisonId: string
  foundAt: number
  newerBox: ShareBox
  olderBox: ShareBox | null
  kind: RevisionChangeKind
  figures: ChangedFigure[]
  guard: ChangeFacts['guard']
  area: string | null
  words: string
}

const KIND_OF: Record<NonNullable<ChangeFacts['kind']>, RevisionChangeKind> = { value: 'changed', moved: 'moved', drawing: 'changed' }

const grown = (low: number, high: number): [number, number] => {
  const size = Math.min(Math.max(high - low, MIN_SHARE), 1)
  return [Math.min(Math.max((low + high) / 2 - size / 2, 0), 1 - size), size]
}

export function regionOf(row: PlacedRow): ShareBox {
  const kept = row.w != null && row.h != null && row.w >= MIN_SHARE && row.h >= MIN_SHARE
  if (!row.points?.length && kept) return { x: row.x, y: row.y, w: row.w as number, h: row.h as number }
  const corners: PagePoint[] = row.points?.length ? row.points : [[row.x, row.y], [row.x + (row.w ?? 0), row.y + (row.h ?? 0)]]
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const [x, w] = grown(Math.min(...xs), Math.max(...xs))
  const [y, h] = grown(Math.min(...ys), Math.max(...ys))
  return { x, y, w, h }
}

const figuresOf = ({ before, after }: ChangeFacts): ChangedFigure[] =>
  before || after ? [{ kind: before && after ? 'changed' : after ? 'added' : 'removed', before, after }] : []

export function movedChange(row: ChangeRow): MovedChange | null {
  if (!row.change || !row.foundIn || row.foundAt === null || row.foundAt < 0) return null
  const words = row.body.split('\n')[0]?.trim().slice(0, MAX_WORDS)
  if (!words) return null
  return {
    comparisonId: row.foundIn,
    foundAt: row.foundAt,
    newerBox: regionOf(row),
    olderBox: null,
    kind: KIND_OF[row.change.kind ?? 'drawing'],
    figures: figuresOf(row.change),
    guard: row.change.guard,
    area: row.change.area,
    words,
  }
}

export interface EngineFound {
  newerBox: ShareBox
  move: object | null
  figures: readonly unknown[]
}

/** The engine's change at an item's place is the item's own when the item was written from it: its kind and its box. */
export function foundTheItem(found: EngineFound, row: ChangeRow): boolean {
  if (!row.change?.kind || row.w === null || row.h === null) return false
  if (changeKindOf({ move: found.move, change: { figures: found.figures } }) !== row.change.kind) return false
  const box = itemBoxOf(found.newerBox)
  return [box.x - row.x, box.y - row.y, box.w - row.w, box.h - row.h].every((gap) => Math.abs(gap) < SAME_PLACE)
}

export function measuredText(mark: { body: string; reading: KeptReading | null }, shapeWord: string, locale: string): string {
  const { body, reading } = mark
  if (!reading) return body
  const figureIn = (language: string) =>
    new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(reading.value)
  const figure = figureIn(locale)
  if ([figure, figureIn('de'), figureIn('en')].some((written) => body.includes(written))) return body
  const value = `${reading.scaleState === 'verified' ? '' : '≈ '}${figure} ${reading.unit === 'm2' ? 'm²' : 'm'}`
  const joint = body === shapeWord ? ' ' : ': '
  const text = `${body}${joint}${value}`
  return text.length > MAX_ANNOTATION_BODY ? body : text
}
