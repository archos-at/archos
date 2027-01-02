import { z } from 'zod'
import { guidKey } from './change-selection'
import { everyMatch, type ReadRows } from './matches'
import { CAD_LIMITS, type CadChangeRow } from './wire'

type Values = Readonly<Record<string, unknown>>

export interface ModelElement {
  guid: string
  values: Values
}

export const cadLeftBehindSchema = z.object({
  property: z.string().max(300),
  has: z.string().max(400),
  guids: z.array(z.string().max(36)).max(5000),
  othersHave: z.string().max(400),
  othersWithIt: z.number().int().positive(),
  others: z.number().int().positive(),
  /** The value they share with the others, such as the build-up they get. */
  nowLike: z.string().max(400),
})
export type CadLeftBehind = z.infer<typeof cadLeftBehindSchema>

const LEAST_OTHERS = 5
const LEAST_KINDS = 2
const NEARLY_ALL = 0.95
const MOSTLY_KNOWN = 0.8
const LEAST_GAIN = 0.5

const worded = (value: unknown): string | null => {
  if (typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.length > 0 ? value.map(String).join('; ') : null
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

interface Usual {
  value: string | null
  count: number
}

function usualOf(elements: readonly ModelElement[], property: string): Usual {
  const counts = new Map<string | null, number>()
  for (const { values } of elements) {
    const value = worded(values[property])
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const [value, count] = [...counts].reduce((most, one) => (one[1] > most[1] ? one : most), [null, 0] as [string | null, number])
  return { value, count }
}

function groupedBy(elements: readonly ModelElement[], property: string): Map<string, ModelElement[]> {
  const groups = new Map<string, ModelElement[]>()
  for (const element of elements) {
    const value = worded(element.values[property])
    if (value !== null) groups.set(value, [...(groups.get(value) ?? []), element])
  }
  return groups
}

const sum = (numbers: readonly number[]): number => numbers.reduce((total, one) => total + one, 0)

/** Whether in this model, whoever knows `key` also knows `property`: a story or a room says nothing about a build-up. */
function goesWith(groups: readonly ModelElement[][], property: string): boolean {
  if (groups.length < LEAST_KINDS) return false
  const all = groups.flat()
  const right = sum(groups.map((group) => usualOf(group, property).count)) / all.length
  const rightWithoutKey = usualOf(all, property).count / all.length
  return right >= MOSTLY_KNOWN && 1 - right <= (1 - rightWithoutKey) * (1 - LEAST_GAIN)
}

interface Changing {
  key: string
  /** Every element of the kind as the model has it now. */
  elements: readonly ModelElement[]
  /** What the change writes, by element. */
  written: ReadonlyMap<string, Values>
}

/** Values that fitted the former `key` of an element, stay as they are, and that nearly all elements with the new one have otherwise. */
export function leftBehind({ key, elements, written }: Changing): CadLeftBehind[] {
  const properties = [...new Set(elements.flatMap(({ values }) => Object.keys(values)))].filter((one) => one !== key)
  const groups = groupedBy(elements, key)
  const large = [...groups.values()].filter((group) => group.length >= LEAST_OTHERS)
  const found = new Map<string, CadLeftBehind>()
  for (const property of properties.filter((one) => goesWith(large, one))) {
    for (const { guid, values } of elements) {
      const change = written.get(guid)
      const [from, to] = [worded(values[key]), worded(change?.[key])]
      if (!change || to === null || to === from || property in change) continue
      const others = (groups.get(to) ?? []).filter((one) => !written.has(one.guid))
      const usual = usualOf(others, property)
      const has = worded(values[property])
      if (others.length < LEAST_OTHERS || usual.count < others.length * NEARLY_ALL || usual.value === null || has === null || has === usual.value) continue
      const place = JSON.stringify([property, to, has])
      const known = found.get(place)
      if (known) known.guids.push(guid)
      else found.set(place, { property, has, guids: [guid], othersHave: usual.value, othersWithIt: usual.count, others: others.length, nowLike: to })
    }
  }
  return [...found.values()]
}

const COLUMNS_A_READ = 30
const MOST_READS = 3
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

/** One value given to several elements of a kind. Numbers given one by one have no others to compare with. */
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

/** What the changed elements keep although it went with what they had before. */
export async function readLeftBehind(changes: readonly CadChangeRow[], readProperties: () => Promise<unknown>, readRows: ReadRows): Promise<CadLeftBehind[]> {
  const reached = sharedValues(changes)
  if (reached.length === 0) return []
  const keys = new Set(reached.map(({ key }) => key))
  const entered = propertiesSchema.parse(await readProperties()).properties.filter((one) => isEntered(one) && !keys.has(one.key)).map(({ key }) => key)
  const width = COLUMNS_A_READ - keys.size
  const reads = Array.from({ length: Math.min(MOST_READS, Math.ceil(entered.length / width)) }, (_, at) => entered.slice(at * width, (at + 1) * width))
  const written = writtenBy(changes)
  const found: CadLeftBehind[] = []
  const said = new Set<string>()
  /** Two values given together may both point at the same one that stays: it is said once. */
  const unsaid = (one: CadLeftBehind): CadLeftBehind[] => {
    const guids = one.guids.filter((guid) => !said.has(`${guid} ${one.property}`))
    for (const guid of guids) said.add(`${guid} ${one.property}`)
    return guids.length > 0 ? [{ ...one, guids }] : []
  }
  for (const type of new Set(reached.map((one) => one.type))) {
    const own = reached.filter((one) => one.type === type).map(({ key }) => key)
    for (const columns of reads) {
      const rows = await everyMatch(readRows, { types: [type], columns: [...own, ...columns] }, CAD_LIMITS.propertyValues)
      const elements = rows.map(({ guid, values }) => ({ guid: guidKey(guid), values }))
      found.push(...own.flatMap((key) => leftBehind({ key, elements, written }).flatMap(unsaid)))
    }
  }
  return found
}
