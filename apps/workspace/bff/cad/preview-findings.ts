import { ApiError } from '@/lib/api/errors'
import { guidKey, guidSet, namesOf } from './change-selection'
import { everyMatch, type MatchedRows, type ReadRows } from './matches'
import { CAD_LIMITS, type CadChangeInput, type CadChangeProposal, type CadChangeRow } from './wire'

type Row = MatchedRows['rows'][number]
type Values = CadChangeInput['properties']
type Searched = Pick<CadChangeProposal, 'sets' | 'numbering' | 'leftOut'>

export interface CadNotReached {
  property: string
  types: string[]
  stories: number[] | null
  reached: number
  total: number
  others: { has: Record<string, unknown>; count: number; names: string }[]
  moreElements: number
}

export interface CadDoubledNumber {
  property: string
  value: string
  names: string
}

export interface CadTakenOutBefore {
  guid: string
  elementId: string | null
  type: string | null
  field: string | null
  wanted: unknown
  times: number
}

export interface CadPreviewFindings {
  alreadySo?: number
  notReached?: CadNotReached[]
  doubled?: CadDoubledNumber[]
  takenOutBefore?: CadTakenOutBefore[]
  notCompared?: string
}

const MOST_SEARCHES = 5
const MOST_GROUPS = 8
const MOST_DOUBLED = 20
const MOST_TAKEN_OUT = 50

type Group = CadNotReached['others'][number]
const lacksAValue = ({ has }: Group): boolean => Object.values(has).some((value) => value === null || value === '')
const likeliestFirst = (one: Group, other: Group): number => Number(lacksAValue(other)) - Number(lacksAValue(one)) || other.count - one.count

function groupedBy(rows: readonly Row[], properties: readonly string[]): Group[] {
  const groups = new Map<string, { has: Record<string, unknown>; rows: Row[] }>()
  for (const row of rows) {
    const has = Object.fromEntries(properties.map((property) => [property, row.values[property] ?? null]))
    const key = JSON.stringify(has)
    const group = groups.get(key) ?? { has, rows: [] }
    group.rows.push(row)
    groups.set(key, group)
  }
  return [...groups.values()].map(({ has, rows: own }) => ({ has, count: own.length, names: namesOf(own) })).sort(likeliestFirst)
}

interface Search {
  property: string
  types: string[]
  stories?: number[]
  conditions: string[]
}

/** Only a search by condition can miss its like: a list of GUIDs, a selection or a whole story says itself what it reaches. */
function searchesOf({ sets, numbering }: Searched): Search[] {
  const found = new Map<string, Search>()
  for (const { property, types, stories, where, guids, ifcGlobalIds, selected } of [...sets, ...numbering]) {
    if (!types?.length || !where?.length || guids || ifcGlobalIds || selected) continue
    const key = JSON.stringify([property, [...types].sort(), stories && [...stories].sort()])
    const conditions = [...(found.get(key)?.conditions ?? []), ...where.map((one) => one.property)]
    found.set(key, { property, types, stories, conditions: [...new Set(conditions)] })
  }
  return [...found.values()]
}

async function notReachedBy(search: Search, values: Values, leftOut: ReadonlySet<string>, readRows: ReadRows): Promise<CadNotReached | null> {
  const { property, types, stories, conditions } = search
  const kind = await everyMatch(readRows, { types, ...(stories ? { stories } : {}), columns: conditions }, CAD_LIMITS.propertyValues)
  const set = guidSet(values.filter((one) => one.property === property).map(({ guid }) => guid))
  const others = kind.filter(({ guid }) => !set.has(guidKey(guid)) && !leftOut.has(guidKey(guid)))
  if (others.length === 0) return null
  const reached = kind.filter(({ guid }) => set.has(guidKey(guid))).length
  const groups = groupedBy(others, conditions)
  const moreElements = groups.slice(MOST_GROUPS).reduce((sum, { count }) => sum + count, 0)
  return { property, types, stories: stories ?? null, reached, total: kind.length, others: groups.slice(0, MOST_GROUPS), moreElements }
}

async function doubledIn(property: string, values: Values, changes: readonly CadChangeRow[], readRows: ReadRows): Promise<CadDoubledNumber[]> {
  const given = new Map(values.filter((one) => one.property === property).map(({ guid, value }) => [guidKey(guid), value]))
  const types = [...new Set(changes.flatMap(({ guid, type }) => (guid && type && given.has(guidKey(guid)) ? [type] : [])))]
  if (types.length === 0) return []
  const bearers = new Map<string, Row[]>()
  for (const row of await everyMatch(readRows, { types, columns: [property] }, CAD_LIMITS.propertyValues)) {
    const value = given.get(guidKey(row.guid)) ?? row.values[property]
    if (value === null || value === undefined || value === '') continue
    bearers.set(String(value), [...(bearers.get(String(value)) ?? []), row])
  }
  const numbers = new Set([...given.values()].map(String))
  return [...bearers].flatMap(([value, rows]) => {
    if (rows.length < 2 || !numbers.has(value)) return []
    const named = rows.map(({ type, elementId, story }) => ({ type, elementId: `${type} ${elementId ?? ''}`.trim() + (story === null ? '' : ` on story ${story}`) }))
    return [{ property, value, names: namesOf(named) }]
  })
}

export function takenOutBefore(changes: readonly CadChangeRow[], earlier: readonly (readonly CadChangeRow[])[]): CadTakenOutBefore[] {
  const place = ({ guid, action, field }: CadChangeRow): string => JSON.stringify([guid && guidKey(guid), action, field])
  const now = new Set(changes.filter((row) => row.guid !== null && !row.follows).map(place))
  const found = new Map<string, CadTakenOutBefore>()
  for (const rows of earlier) {
    for (const [key, { guid, elementId, type, field, after }] of new Map(rows.map((row) => [place(row), row]))) {
      if (guid === null || !now.has(key)) continue
      const known = found.get(key)
      if (known) known.times += 1
      else found.set(key, { guid, elementId, type, field, wanted: after ?? null, times: 1 })
    }
  }
  return [...found.values()].sort((one, other) => other.times - one.times).slice(0, MOST_TAKEN_OUT)
}

interface Previewed {
  given: Searched
  values: Values
  changes: readonly CadChangeRow[]
  alreadySo: number
  takenOutEarlier: readonly (readonly CadChangeRow[])[]
  readRows: ReadRows
}

/** A comparison that fails costs its findings and never the preview; what was not compared is said. */
export async function previewFindings({ given, values, changes, alreadySo, takenOutEarlier, readRows }: Previewed): Promise<CadPreviewFindings> {
  const before = takenOutBefore(changes, takenOutEarlier)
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
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    findings.notCompared = error.message
  }
  return findings
}
