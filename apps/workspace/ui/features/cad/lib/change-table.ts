import { countedRows, elementsIn, followsFromTheChange, isSettingOfAThing } from '@/lib/cad/change-selection'
import type { CadMeasuredFrom } from '@/lib/cad/read-wire'
import type { CadChangeRow } from '@/lib/cad/wire'
import { fieldBehindFlag, isFlagBeside } from './field-names'

export type ChangeAction = CadChangeRow['action']

export interface ChangeGroup {
  key: string
  action: ChangeAction
  field: string | null
  rows: CadChangeRow[]
}

export type TableLine =
  | { kind: 'group'; key: string; group: ChangeGroup }
  | { kind: 'row'; key: string; row: CadChangeRow; group: ChangeGroup; position: number }

const ACTION_ORDER: Record<ChangeAction, number> = { delete: 0, create: 1, set: 2, modify: 2 }

const byName = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

function compareRows(a: CadChangeRow, b: CadChangeRow): number {
  const story = (a.story ?? Number.POSITIVE_INFINITY) - (b.story ?? Number.POSITIVE_INFINITY)
  if (story !== 0 && !Number.isNaN(story)) return story
  if (a.elementId === null || b.elementId === null)
    return Number(a.elementId === null) - Number(b.elementId === null)
  return byName.compare(a.elementId, b.elementId)
}

export interface ValueStep {
  key: string
  before: unknown
  after: unknown
  rows: CadChangeRow[]
}

const LISTED_STEPS = 6

/** Rows with the same values before and after, the rarest first: those are what a person has to judge. Null when nearly every row differs. */
export function valueSteps(rows: readonly CadChangeRow[]): ValueStep[] | null {
  const steps = new Map<string, ValueStep>()
  for (const row of rows) {
    const key = JSON.stringify([row.before ?? null, row.after ?? null])
    const step = steps.get(key)
    if (step) step.rows.push(row)
    else steps.set(key, { key, before: row.before, after: row.after, rows: [row] })
  }
  if (steps.size > LISTED_STEPS) return null
  return [...steps.values()].sort((a, b) => a.rows.length - b.rows.length)
}

function oddFirst(rows: readonly CadChangeRow[]): CadChangeRow[] {
  const sorted = [...rows].sort(compareRows)
  return valueSteps(sorted)?.flatMap((step) => step.rows) ?? sorted
}

export function groupChanges(changes: readonly CadChangeRow[]): ChangeGroup[] {
  const groups = new Map<string, CadChangeRow[]>()
  for (const row of changes) {
    const kind = row.action === 'modify' ? 'set' : row.action
    const key = `${kind}:${row.field ?? ''}:${row.part ?? ''}`
    const rows = groups.get(key)
    if (rows) rows.push(row)
    else groups.set(key, [row])
  }
  return [...groups]
    .map(([key, rows]) => ({
      key,
      action: rows[0].action,
      field: rows[0].field,
      rows: oddFirst(rows),
    }))
    .sort((a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action])
}

export function tableLines(groups: readonly ChangeGroup[]): TableLine[] {
  let position = 0
  return groups.flatMap((group) => [
    { kind: 'group' as const, key: group.key, group },
    ...group.rows.map((row, index) => ({
      kind: 'row' as const,
      key: `${group.key}:${row.guid ?? 'new'}:${index}`,
      row,
      group,
      position: ++position,
    })),
  ])
}

export const guidsOf = (rows: readonly CadChangeRow[]): string[] => [
  ...new Set(rows.flatMap((row) => (row.guid ? [row.guid] : []))),
]

export const typeOfGroup = ({ rows }: ChangeGroup): string | null => commonType(rows)

export const commonType = (rows: readonly CadChangeRow[]): string | null => common(rows, 'type')

export const commonPart = (rows: readonly CadChangeRow[]): string | null => common(rows, 'part') ?? null

export const areUnlikeSettings = (rows: readonly CadChangeRow[]): boolean => rows.length > 0 && rows.every(isSettingOfAThing) && commonType(rows) === null

const referenceOf = ({ measuredFrom }: CadChangeRow): string => JSON.stringify(measuredFrom ?? null)

export function commonReference(rows: readonly CadChangeRow[]): CadMeasuredFrom | undefined {
  const [first] = rows
  return first && rows.every((row) => referenceOf(row) === referenceOf(first)) ? first.measuredFrom : undefined
}

export const askedRows = (rows: readonly CadChangeRow[]): CadChangeRow[] => rows.filter((row) => !followsFromTheChange(row))

export const computedRows = (rows: readonly CadChangeRow[]): CadChangeRow[] => rows.filter(followsFromTheChange)

const ROOM_ON_EACH_SIDE = /^\s*\p{L}+:\s*(.+?)\s+\p{L}+:\s*(.+?)\s*$/u

const PROPERTY_OF_ROOMS = /(?:raum|room|zone)[^/]*$/i

const oneRoomNameOnBothSides = (value: unknown): string | null => {
  const [, from, to] = (typeof value === 'string' && ROOM_ON_EACH_SIDE.exec(value)) || []
  return from !== undefined && from === to ? from : null
}

export function doorsWithOneRoomName(rows: readonly CadChangeRow[]): { elementId: string | null; room: string }[] {
  return computedRows(rows).flatMap(({ type, field, before, after, elementId }) => {
    if (type !== 'Door' || !PROPERTY_OF_ROOMS.test(field ?? '') || oneRoomNameOnBothSides(before) !== null) return []
    const room = oneRoomNameOnBothSides(after)
    return room === null ? [] : [{ elementId, room }]
  })
}

export const commonAction = (rows: readonly CadChangeRow[]): Exclude<ChangeAction, 'set'> | null => {
  const [first, ...more] = new Set(rows.map(({ action }) => (action === 'set' ? 'modify' : action)))
  return more.length > 0 ? null : (first ?? null)
}

function common<Key extends keyof CadChangeRow>(rows: readonly CadChangeRow[], key: Key): CadChangeRow[Key] | null {
  const first = rows[0]?.[key] ?? null
  return rows.every((row) => row[key] === first) ? first : null
}

/** A change the CAD program reports without saying what it was and what it becomes. */
export const saysNothing = ({ before, after }: CadChangeRow): boolean =>
  (before ?? null) === null && (after ?? null) === null

const COMMAND_NAME = /^[A-Z]\w*$/

export const saidByStep = (rows: readonly CadChangeRow[]): string[] => [
  ...new Set(rows.filter((row) => row.guid === null && row.type === null && saysNothing(row)).flatMap(({ field }) => (field && !COMMAND_NAME.test(field) ? [field] : []))),
]

const NAMED_VALUES = 2

export function commonest(values: readonly string[]): { named: string[]; more: number } {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  const ranked = [...counts].sort(([, a], [, b]) => b - a).map(([value]) => value)
  return { named: ranked.slice(0, NAMED_VALUES), more: Math.max(0, ranked.length - NAMED_VALUES) }
}

export function countByType(
  rows: readonly CadChangeRow[],
  nameOf: (type: string) => string | null
): { type: string | null; elements: number }[] {
  const types = new Map<string | null, CadChangeRow[]>()
  for (const row of rows) {
    const type = row.type === null ? null : nameOf(row.type)
    types.set(type, [...(types.get(type) ?? []), row])
  }
  return [...types]
    .map(([type, own]) => ({ type, elements: elementsIn(own) }))
    .sort((a, b) => b.elements - a.elements)
}

export interface ElementKind {
  type: string | null
  part: string | null
  elements: number
}

export function kindsOf(rows: readonly CadChangeRow[]): ElementKind[] {
  const kinds = new Map<string, CadChangeRow[]>()
  for (const row of countedRows(rows)) {
    const key = JSON.stringify([row.type, row.part ?? null])
    kinds.set(key, [...(kinds.get(key) ?? []), row])
  }
  return [...kinds.values()]
    .map((own) => ({ type: own[0].type, part: own[0].part ?? null, elements: elementsIn(own) }))
    .sort((a, b) => b.elements - a.elements)
}

export interface VisibleRange {
  first: number
  last: number
  offsets: readonly number[]
  height: number
}

export function visibleLines(
  heights: readonly number[],
  top: number,
  viewport: number,
  overscan = 6
): VisibleRange {
  const offsets: number[] = []
  let height = 0
  for (const each of heights) {
    offsets.push(height)
    height += each
  }
  let first = offsets.findIndex((offset, index) => offset + heights[index] > top)
  if (first === -1) first = Math.max(0, heights.length - 1)
  let last = first
  while (last + 1 < heights.length && offsets[last + 1] < top + viewport) last += 1
  return {
    first: Math.max(0, first - overscan),
    last: Math.min(heights.length - 1, last + overscan),
    offsets,
    height,
  }
}

export function onlyAfter(rows: readonly CadChangeRow[]): string | null {
  const texts = new Set(rows.filter(({ field }) => !field || !isFlagBeside(field)).map(({ after }) => after))
  const [only] = texts
  return texts.size === 1 && typeof only === 'string' && only ? only : null
}

const WRITES: ReadonlySet<CadChangeRow['action']> = new Set(['modify', 'set'])

export const writtenRows = (rows: readonly CadChangeRow[]): CadChangeRow[] =>
  rows.filter((row) => row.field && row.type && WRITES.has(row.action) && !followsFromTheChange(row))

export const writtenFields = (rows: readonly CadChangeRow[]): string[] => [
  ...new Set(writtenRows(rows).flatMap(({ field }) => field ?? [])),
]

export function withoutFlagsBeside(rows: readonly CadChangeRow[]): CadChangeRow[] {
  const said = new Set(rows.map(({ guid, field }) => `${guid} ${field}`))
  return rows.filter(
    ({ guid, field }) => !field || !isFlagBeside(field) || !said.has(`${guid} ${fieldBehindFlag(field)}`)
  )
}

const COORDINATE = /^(.+)\.[xy]$/
const WHOLE_ELEMENT = 'moveVector'
const ENDS: ReadonlySet<string> = new Set(['begCoordinate', 'endCoordinate'])
const SAME_WAY = 0.0005

interface Shift {
  x: number
  y: number
}

const pointOf = ({ guid, field, before, after }: CadChangeRow): string | null =>
  guid && typeof before === 'number' && typeof after === 'number' ? (COORDINATE.exec(field ?? '')?.[1] ?? null) : null

const isSameWay = (one: Shift, other: Shift): boolean => Math.hypot(one.x - other.x, one.y - other.y) < SAME_WAY

/** One row per element that goes somewhere, with how far it goes, instead of one per coordinate; a wall of which only one end moves keeps that end. */
export function withPlacesTogether(rows: readonly CadChangeRow[]): CadChangeRow[] {
  const shifts = new Map<string, Map<string, Shift>>()
  for (const row of rows) {
    const point = pointOf(row)
    if (!row.guid || !point) continue
    const points = shifts.get(row.guid) ?? new Map<string, Shift>()
    const shift = points.get(point) ?? { x: 0, y: 0 }
    points.set(point, { ...shift, [row.field?.endsWith('.x') ? 'x' : 'y']: Number(row.after) - Number(row.before) })
    shifts.set(row.guid, points)
  }
  const told = new Set<string>()
  return rows.flatMap((row) => {
    const point = pointOf(row)
    if (!row.guid || !point) return [row]
    const points = shifts.get(row.guid) ?? new Map<string, Shift>()
    const [first, ...others] = points.values()
    const goesAsAWhole = others.length > 0 ? others.every((one) => isSameWay(one, first)) : !ENDS.has(point)
    const field = goesAsAWhole ? WHOLE_ELEMENT : point
    const shift = goesAsAWhole ? first : points.get(point)
    if (!shift || told.has(`${row.guid} ${field}`)) return []
    told.add(`${row.guid} ${field}`)
    return [{ ...row, field, before: 0, after: Math.hypot(shift.x, shift.y) }]
  })
}

export const readable = (rows: readonly CadChangeRow[]): CadChangeRow[] => withPlacesTogether(withoutFlagsBeside(rows))

export const EACH_AT_FIRST = 8
export const EACH_AT_MOST = 60

export function toldOneByOne({ action, rows }: ChangeGroup): boolean {
  if (action === 'create' || action === 'delete' || rows.length < 2 || rows.every(saysNothing)) return false
  const after = new Set(rows.map((row) => JSON.stringify(row.after ?? null))).size
  return after > 1 && (after * 2 > rows.length || valueSteps(rows) === null)
}

export const inOrderOfAfter = (rows: readonly CadChangeRow[]): CadChangeRow[] =>
  [...rows].sort((a, b) => byName.compare(String(a.after ?? ''), String(b.after ?? '')))
