import { z } from 'zod'
import { guidKey } from './change-selection'
import type { ReadRows } from './matches'
import { CAD_LIMITS, type CadChangeRow } from './wire'

type Values = Readonly<Record<string, unknown>>

export interface ModelElement {
  guid: string
  values: Values
}

export const cadLeftBehindSchema = z.object({
  property: z.string().max(300),
  has: z.string().max(400).nullable(),
  guids: z.array(z.string().max(36)).max(5000),
  othersHave: z.string().max(400).nullable(),
  othersWithIt: z.number().int().positive(),
  others: z.number().int().positive(),
  nowLike: z.string().max(400),
})
export type CadLeftBehind = z.infer<typeof cadLeftBehindSchema>

export interface CadFirstOfKind {
  nowLike: string
  others: number
  changed: number
  kept: { property: string; value: string; count: number }[]
}

const LEAST_OTHERS = 4
const MOST = 0.5

const worded = (value: unknown): string | null => {
  if (typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.length > 0 ? value.map(String).join('; ') : null
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

type Counted = ReadonlyMap<string | null, number>

function countedBy(elements: readonly ModelElement[], property: string): Counted {
  const counts = new Map<string | null, number>()
  for (const { values } of elements) {
    const value = worded(values[property])
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

const usualIn = (counts: Counted): [string | null, number] => [...counts].reduce((most, one) => (one[1] > most[1] ? one : most), [null, 0])

interface Changing {
  key: string
  elements: readonly ModelElement[]
  written: ReadonlyMap<string, Values>
}

interface Moved {
  to: string
  moved: ModelElement[]
  others: ModelElement[]
}

function movedIn({ key, elements, written }: Changing): (Moved & { mates: ModelElement[] })[] {
  const groups = Map.groupBy(elements, ({ values }) => worded(values[key]))
  const stays = (all: readonly ModelElement[]) => all.filter(({ guid }) => !written.has(guid))
  const moved = elements.flatMap((element) => {
    const [from, to] = [worded(element.values[key]), worded(written.get(element.guid)?.[key])]
    return from !== null && to !== null && to !== from ? [{ element, from, to }] : []
  })
  return [...Map.groupBy(moved, ({ from, to }) => JSON.stringify([from, to])).values()].map((some) => {
    const former = groups.get(some[0].from) ?? []
    const staying = stays(former)
    return { to: some[0].to, moved: some.map(({ element }) => element), others: stays(groups.get(some[0].to) ?? []), mates: staying.length > 0 ? staying : former }
  })
}

const propertiesOf = ({ key, elements }: Changing): string[] => [...new Set(elements.flatMap(({ values }) => Object.keys(values)))].filter((one) => one !== key)

/** Values most had with the former `key`, that stay as they are, and that nobody has with the new one, where most agree on another. */
export function leftBehind(changing: Changing): CadLeftBehind[] {
  const found = new Map<string, CadLeftBehind>()
  const properties = propertiesOf(changing)
  for (const { to, moved, others, mates } of movedIn(changing)) {
    if (others.length < LEAST_OTHERS) continue
    for (const property of properties) {
      const [now, before] = [countedBy(others, property), countedBy(mates, property)]
      const [othersHave, othersWithIt] = usualIn(now)
      if (othersWithIt < others.length * (othersHave === null ? 1 : MOST)) continue
      for (const { guid, values } of moved) {
        const has = worded(values[property])
        const hadIt = (before.get(has) ?? 0) - (mates.some((mate) => mate.guid === guid) ? 1 : 0)
        if (now.has(has) || property in (changing.written.get(guid) ?? {}) || hadIt === 0 || hadIt < mates.length * MOST) continue
        const place = JSON.stringify([property, to, has])
        const known = found.get(place)
        if (known) known.guids.push(guid)
        else found.set(place, { property, has, guids: [guid], othersHave, othersWithIt, others: others.length, nowLike: to })
      }
    }
  }
  return [...found.values()]
}

/** What most of the changed elements keep, where too few others have the new value to say whether it still fits. */
export function firstOfKind(changing: Changing): CadFirstOfKind[] {
  const properties = propertiesOf(changing)
  return [...Map.groupBy(movedIn(changing), ({ to }) => to)].flatMap(([nowLike, some]) => {
    const moved = some.flatMap((one) => one.moved)
    const others = some[0].others.length
    if (others >= LEAST_OTHERS) return []
    const kept = properties.flatMap((property) => {
      const [value, count] = usualIn(countedBy(moved.filter(({ guid }) => !(property in (changing.written.get(guid) ?? {}))), property))
      return value !== null && count >= moved.length * MOST ? [{ property, value, count }] : []
    })
    return kept.length > 0 ? [{ nowLike, others, changed: moved.length, kept }] : []
  })
}

const COLUMNS_A_READ = 29
const MOST_COLUMNS = 87
const SAMPLE = 40
const MOST_VALUES = 3
const MOST_KEYS = 3
const LAYER = 'ModelView_LayerName'
const TOLD_IN_WORDS = new Set(['string', 'singleEnum', 'multiEnum', 'boolean', 'stringList'])

const propertiesSchema = z.object({ properties: z.array(z.object({ key: z.string(), type: z.string(), editable: z.boolean(), calculated: z.boolean().default(false) })) })
type Property = z.infer<typeof propertiesSchema>['properties'][number]

/** What Archicad works out follows by itself; only what somebody entered can stay behind. */
const isEntered = ({ key, type, editable, calculated }: Property): boolean => key === LAYER || (editable && !calculated && TOLD_IN_WORDS.has(type))

interface Reached {
  type: string
  key: string
}

function sharedValues(changes: readonly CadChangeRow[]): Reached[] {
  const values = new Map<string, Reached & { guids: Set<string>; after: Set<string> }>()
  for (const { guid, type, field, after, follows } of changes) {
    if (!guid || !type || !field || follows || typeof after !== 'string') continue
    const place = JSON.stringify([type, field])
    const known = values.get(place) ?? { type, key: field, guids: new Set(), after: new Set() }
    known.guids.add(guidKey(guid))
    known.after.add(after)
    values.set(place, known)
  }
  return [...values.values()].filter(({ guids, after }) => after.size === 1 || after.size < guids.size).slice(0, MOST_KEYS)
}

function writtenBy(changes: readonly CadChangeRow[]): Map<string, Record<string, unknown>> {
  const written = new Map<string, Record<string, unknown>>()
  for (const { guid, field, after } of changes) {
    if (guid && field) written.set(guidKey(guid), { ...written.get(guidKey(guid)), [field]: after })
  }
  return written
}

interface Stays {
  leftBehind: CadLeftBehind[]
  firstOfKind: CadFirstOfKind[]
}

const spread = <T,>(all: readonly T[], most: number): T[] => all.filter((_, at) => at % Math.ceil(all.length / most) === 0)

const both = (changing: Changing): Stays => ({ leftBehind: leftBehind(changing), firstOfKind: firstOfKind(changing) })

const namedIn = ({ leftBehind: behind, firstOfKind: first }: Stays): string[] => [
  ...new Set([...behind, ...first.flatMap(({ kept }) => kept)].map(({ property }) => property)),
]

const distinct = (values: readonly unknown[]): string[] => [...new Set(values)].filter((one): one is string => typeof one === 'string' && one !== '').slice(0, MOST_VALUES)

const elementsFound = z.object({ rows: z.array(z.object({ guid: z.string(), values: z.record(z.string(), z.unknown()) })) })

async function readElements(readRows: ReadRows, chosen: Record<string, unknown>, limit: number): Promise<ModelElement[]> {
  const { rows } = elementsFound.parse(await readRows({ ...chosen, limit, offset: 0 }))
  return rows.map(({ guid, values }) => ({ guid: guidKey(guid), values }))
}

interface Shared extends Reached {
  rows: readonly CadChangeRow[]
}

async function comparable({ type, key, rows }: Shared, columns: readonly string[], most: number, readRows: ReadRows, everyMoved = false): Promise<ModelElement[]> {
  const like = [...distinct(rows.map(({ after }) => after)), ...distinct(rows.map(({ before }) => before))]
  const asked = { types: [type], columns: [key, ...columns] }
  const moved = (everyMoved ? rows : spread(rows, most)).flatMap(({ guid }) => guid ?? [])
  const parts = Array.from({ length: Math.ceil(moved.length / most) }, (_, at) => moved.slice(at * most, (at + 1) * most))
  const found = await Promise.all([
    ...parts.map((guids) => readElements(readRows, { ...asked, guids }, most)),
    ...[...new Set(like)].map((value) => readElements(readRows, { ...asked, where: [{ property: key, operator: 'eq', value }] }, most)),
  ])
  return [...new Map(found.flat().map((one) => [one.guid, one])).values()]
}

export async function readLeftBehind(changes: readonly CadChangeRow[], readProperties: () => Promise<unknown>, readRows: ReadRows): Promise<Stays> {
  const reached = sharedValues(changes)
  if (reached.length === 0) return { leftBehind: [], firstOfKind: [] }
  const keys = new Set(reached.map(({ key }) => key))
  const entered = propertiesSchema.parse(await readProperties()).properties.filter((one) => isEntered(one) && !keys.has(one.key)).map(({ key }) => key)
  const written = writtenBy(changes)
  const found: Stays = { leftBehind: [], firstOfKind: [] }
  const said = new Set<string>()
  const unsaid = (one: CadLeftBehind): CadLeftBehind[] => {
    const guids = one.guids.filter((guid) => !said.has(`${guid} ${one.property}`))
    for (const guid of guids) said.add(`${guid} ${one.property}`)
    return guids.length > 0 ? [{ ...one, guids }] : []
  }
  for (const { type, key } of reached) {
    const shared = { type, key, rows: changes.filter((row) => row.type === type && row.field === key && row.guid && !row.follows) }
    const named: string[] = []
    for (let at = 0; at < Math.min(entered.length, MOST_COLUMNS); at += COLUMNS_A_READ) {
      const columns = entered.slice(at, at + COLUMNS_A_READ)
      named.push(...namedIn(both({ key, elements: await comparable(shared, columns, SAMPLE, readRows), written })))
    }
    if (named.length === 0) continue
    const exact = both({ key, elements: await comparable(shared, named, CAD_LIMITS.rows, readRows, true), written })
    found.leftBehind.push(...exact.leftBehind.flatMap(unsaid))
    found.firstOfKind.push(...exact.firstOfKind)
  }
  return found
}
