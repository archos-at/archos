import { UnprocessableError } from '@/lib/api/errors'
import { guidKey, guidSet, namesOf } from './change-selection'
import { readLeftBehind, type CadLeftBehind } from './left-behind'
import { everyMatch, type MatchedRows, type ReadRows } from './matches'
import { CAD_LIMITS, type CadChangeInput, type CadChangeProposal, type CadChangeRow } from './wire'

type Row = MatchedRows['rows'][number]
type Values = CadChangeInput['properties']
type Searched = Pick<CadChangeProposal, 'sets' | 'numbering' | 'properties' | 'leftOut'>

export interface CadNotReached {
  types: string[]
  stories: number[] | null
  by: string[]
  reached: number
  total: number
  others: { has: (string | null)[]; count: number; names?: string }[]
}

export interface CadDoubledNumber {
  property: string
  value: string
  names: string
}

export interface CadTakenOutBefore {
  guid: string
  elementId: string | null
  wanted: unknown
  times: number
}

export interface CadPreviewFindings {
  alreadySo?: number
  notReached?: CadNotReached[]
  doubled?: CadDoubledNumber[]
  takenOutBefore?: CadTakenOutBefore[]
  leftBehind?: CadLeftBehind[]
  notCompared?: 'too_many' | 'no_answer'
}

const MOST_SEARCHES = 5
const MOST_GROUPS = 5
const MOST_DOUBLED = 10
const MOST_TAKEN_OUT = 20

const isUnset = (value: unknown): boolean => value === null || value === undefined || value === ''

const saidOf = (value: unknown): string | null => (isUnset(value) ? null : typeof value === 'number' ? 'number' : String(value))

function groupedByValue(rows: readonly Row[], by: readonly string[]): CadNotReached['others'] {
  const groups = new Map<string, { has: (string | null)[]; rows: Row[] }>()
  for (const row of rows) {
    const has = by.map((property) => saidOf(row.values[property]))
    const key = JSON.stringify(has)
    groups.set(key, { has, rows: [...(groups.get(key)?.rows ?? []), row] })
  }
  return [...groups.values()]
    .map(({ has, rows: alike }) => ({ has, count: alike.length, ...(has.includes(null) ? { names: namesOf(alike) } : {}) }))
    .sort((one, other) => Number(other.has.includes(null)) - Number(one.has.includes(null)) || other.count - one.count)
    .slice(0, MOST_GROUPS)
}

interface Search {
  properties: string[]
  types: string[]
  stories?: number[]
  conditions: string[]
}

/** Only a search by condition can miss its like: a list of GUIDs, a selection or a whole story says itself what it reaches. */
function searchesOf({ sets, numbering }: Searched): Search[] {
  const found = new Map<string, Search>()
  for (const { property, types, stories, where, guids, ifcGlobalIds, selected } of [...sets, ...numbering]) {
    if (!types?.length || !where?.length || guids || ifcGlobalIds || selected) continue
    const key = JSON.stringify([[...types].sort(), stories && [...stories].sort()])
    const wantsAValue = new Set(where.filter(({ operator }) => operator === 'notEmpty').map((one) => one.property))
    const compared = where.map((one) => one.property).filter((one) => !wantsAValue.has(one))
    const known = found.get(key)
    const conditions = [...new Set([...(known?.conditions ?? []), ...compared])]
    if (conditions.length > 0) found.set(key, { types, stories, conditions, properties: [...(known?.properties ?? []), property] })
  }
  return [...found.values()]
}

async function notReachedBy(search: Search, values: Values, leftOut: ReadonlySet<string>, readRows: ReadRows): Promise<CadNotReached | null> {
  const { properties, types, stories, conditions } = search
  const kind = await everyMatch(readRows, { types, ...(stories ? { stories } : {}), columns: conditions }, CAD_LIMITS.propertyValues)
  const set = guidSet(values.filter((one) => properties.includes(one.property)).map(({ guid }) => guid))
  const others = kind.filter(({ guid }) => !set.has(guidKey(guid)) && !leftOut.has(guidKey(guid)))
  const isMeasured = ({ values: has }: Row, property: string): boolean => typeof has[property] === 'number'
  const by = conditions.filter((property) => others.some((row) => !isMeasured(row, property)))
  const unclear = others.filter((row) => by.some((property) => !isMeasured(row, property)))
  if (unclear.length === 0) return null
  return { types, stories: stories ?? null, by, reached: kind.filter(({ guid }) => set.has(guidKey(guid))).length, total: kind.length, others: groupedByValue(unclear, by) }
}

const isRepeated = (rows: readonly Row[]): boolean => rows.length > 1
const onSeveralStories = (rows: readonly Row[]): boolean => new Set(rows.map(({ story }) => story)).size > 1

/** Where numbers start anew on every story, only those on one story collide. */
function colliding(rows: readonly Row[], startsAnew: boolean): Row[] {
  return startsAnew ? rows.filter((row) => rows.some((other) => other !== row && other.story === row.story)) : [...rows]
}

async function doubledIn(property: string, values: Values, changes: readonly CadChangeRow[], readRows: ReadRows): Promise<CadDoubledNumber[]> {
  const given = new Map(values.filter((one) => one.property === property).map(({ guid, value }) => [guidKey(guid), value]))
  const isGiven = (row: Row): boolean => given.has(guidKey(row.guid))
  const types = [...new Set(changes.flatMap(({ guid, type }) => (guid && type && given.has(guidKey(guid)) ? [type] : [])))]
  if (types.length === 0) return []
  const bearers = new Map<string, Row[]>()
  for (const row of await everyMatch(readRows, { types, columns: [property] }, CAD_LIMITS.propertyValues)) {
    const value = given.get(guidKey(row.guid)) ?? row.values[property]
    if (!isUnset(value)) bearers.set(String(value), [...(bearers.get(String(value)) ?? []), row])
  }
  const startsAnew = [...bearers.values()].some((rows) => onSeveralStories(rows.filter(isGiven)) || onSeveralStories(rows.filter((row) => !isGiven(row))))
  return [...bearers].flatMap(([value, rows]) => {
    const same = colliding(rows, startsAnew)
    if (!isRepeated(same) || !same.some(isGiven)) return []
    const named = same.map(({ type, elementId, story }) => ({ type, elementId: `${type} ${elementId ?? ''}`.trim() + (story === null ? '' : ` story ${story}`) }))
    return [{ property, value, names: namesOf(named) }]
  })
}

export function takenOutBefore(changes: readonly CadChangeRow[], earlier: readonly (readonly CadChangeRow[])[]): CadTakenOutBefore[] {
  const place = ({ guid, action, field, after }: CadChangeRow): string => JSON.stringify([guid && guidKey(guid), action, field, after ?? null])
  const now = new Set(changes.filter((row) => row.guid !== null && !row.follows).map(place))
  const found = new Map<string, CadTakenOutBefore>()
  for (const rows of earlier) {
    for (const [key, { guid, elementId, after }] of new Map(rows.map((row) => [place(row), row]))) {
      if (guid === null || !now.has(key)) continue
      const known = found.get(key)
      if (known) known.times += 1
      else found.set(key, { guid, elementId, wanted: after ?? null, times: 1 })
    }
  }
  return [...found.values()].sort((one, other) => other.times - one.times).slice(0, MOST_TAKEN_OUT)
}

function foundBySearch({ sets, numbering, properties }: Searched, changes: readonly CadChangeRow[]): CadChangeRow[] {
  const lines = [...sets, ...numbering]
  const named = guidSet([...lines.flatMap(({ guids }) => guids ?? []), ...properties.map(({ guid }) => guid)])
  const pointedAt = new Set(lines.filter(({ selected, ifcGlobalIds }) => selected || ifcGlobalIds).map(({ property }) => property))
  return changes.filter(({ guid, field }) => guid !== null && !named.has(guidKey(guid)) && !(field && pointedAt.has(field)))
}

interface Previewed {
  given: Searched
  values: Values
  changes: readonly CadChangeRow[]
  alreadySo: number
  takenOutEarlier: readonly (readonly CadChangeRow[])[]
  readRows: ReadRows
  readProperties: () => Promise<unknown>
  signal?: AbortSignal
}

/** A comparison that fails costs its findings and never the preview. */
export async function previewFindings({ given, values, changes, alreadySo, takenOutEarlier, readRows, readProperties, signal }: Previewed): Promise<CadPreviewFindings> {
  const before = takenOutBefore(foundBySearch(given, changes), takenOutEarlier)
  const findings: CadPreviewFindings = { ...(alreadySo > 0 ? { alreadySo } : {}), ...(before.length > 0 ? { takenOutBefore: before } : {}) }
  if (changes.length === 0) return findings
  const leftOut = guidSet(given.leftOut.flatMap(({ guid }) => guid ?? []))
  try {
    const notReached: CadNotReached[] = []
    for (const search of searchesOf(given).slice(0, MOST_SEARCHES)) {
      const missed = await notReachedBy(search, values, leftOut, readRows)
      if (missed) notReached.push(missed)
    }
    if (notReached.length > 0) findings.notReached = notReached
    const doubled: CadDoubledNumber[] = []
    for (const property of new Set(given.numbering.map((one) => one.property))) doubled.push(...(await doubledIn(property, values, changes, readRows)))
    if (doubled.length > 0) findings.doubled = doubled.slice(0, MOST_DOUBLED)
    const behind = await readLeftBehind(changes, readProperties, readRows)
    if (behind.length > 0) findings.leftBehind = behind
  } catch (error) {
    if (signal?.aborted) throw error
    findings.notCompared = error instanceof UnprocessableError ? 'too_many' : 'no_answer'
  }
  return findings
}
