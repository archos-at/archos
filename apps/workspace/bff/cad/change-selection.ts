import type { CadChangeInput, CadChangeRow, CadConflict } from './wire'

type Step = CadChangeInput['steps'][number]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const guidKey = (guid: string): string => guid.toUpperCase()
export const guidSet = (guids: Iterable<string>): ReadonlySet<string> => new Set(Array.from(guids, guidKey))

export const followsFromTheChange = (row: Pick<CadChangeRow, 'follows'>): boolean => row.follows === true

const namesSomething = ({ guid, type }: Pick<CadChangeRow, 'guid' | 'type'>): boolean => guid !== null || type !== null

/** The rows a change is counted by. A new entry of the project, such as a composite, is what an element gets and counts only where nothing else does. */
export function countedRows(rows: readonly CadChangeRow[]): CadChangeRow[] {
  const named = rows.filter((row) => !followsFromTheChange(row) && namesSomething(row))
  const elements = named.filter((row) => !row.kept)
  return elements.length > 0 ? elements : named
}

const thingOf = (row: CadChangeRow, at: number): string => {
  if (row.guid) return guidKey(row.guid)
  return isSettingOfAThing(row) ? JSON.stringify([row.type, row.elementId]) : String(at)
}

export const isSettingOfAThing = ({ guid, type, action, field }: CadChangeRow): boolean =>
  guid === null && type !== null && field !== null && (action === 'modify' || action === 'set')

/** The one number of a change, on the card, in its title and in Archicad's undo list. */
export function elementsIn(rows: readonly CadChangeRow[]): number {
  return new Set(countedRows(rows).map(thingOf)).size
}

const NAMES_ITS_ELEMENT = ['elementId', 'parentElementId', 'navigatorItemId'] as const

export function guidOf(item: unknown): string | null {
  if (!isRecord(item)) return null
  const named = NAMES_ITS_ELEMENT.map((name) => item[name]).find(isRecord)
  return typeof named?.guid === 'string' ? named.guid : null
}

export function elementOf(item: unknown): string | null {
  const guid = guidOf(item)
  return guid && guidKey(guid)
}

export const isTouched = (row: Pick<CadChangeRow, 'guid'>, guids: ReadonlySet<string>): boolean =>
  row.guid !== null && guids.has(guidKey(row.guid))

const mentions = (value: unknown, guids: ReadonlySet<string>): boolean => {
  const text = JSON.stringify(value).toUpperCase()
  return [...guids].some((guid) => text.includes(guid))
}
const pointsAtEarlierStep = (steps: readonly Step[]): boolean => JSON.stringify(steps).includes('"resultOf"')

function stepWithout(step: Step, guids: ReadonlySet<string>): Step | 'gone' | 'inseparable' {
  if (!mentions(step.params, guids)) return step
  if (guids.has(elementOf(step.params) ?? '')) return 'gone'
  const lists = Object.entries(step.params).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
  const [[name, items] = ['', []], ...others] = lists
  if (others.length > 0 || !items.every((item) => elementOf(item) !== null)) return 'inseparable'
  const kept = items.filter((item) => !guids.has(elementOf(item) ?? ''))
  const params = { ...step.params, [name]: kept }
  if (mentions(params, guids)) return 'inseparable'
  return kept.length === 0 ? 'gone' : { ...step, params }
}

export function withoutElements(input: CadChangeInput, guids: ReadonlySet<string>): CadChangeInput | 'inseparable' {
  const steps = input.steps.map((step) => stepWithout(step, guids))
  if (steps.includes('inseparable')) return 'inseparable'
  if (steps.some((step, at) => step !== input.steps[at]) && pointsAtEarlierStep(input.steps)) return 'inseparable'
  return {
    ...input,
    properties: input.properties.filter((one) => !guids.has(guidKey(one.guid))),
    steps: steps.filter((step): step is Step => typeof step !== 'string'),
  }
}

const inOrder = (_: string, value: unknown): unknown =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value
const place = (row: CadChangeRow): string => JSON.stringify([row.guid && guidKey(row.guid), row.action, row.field, row.guid ? null : [row.type, row.elementId]])
const whole = (row: CadChangeRow): string => JSON.stringify([place(row), row.type, row.elementId, row.story, row.before, row.after, row.beforeStatus ?? null], inOrder)

function notIn(rows: readonly CadChangeRow[], others: readonly CadChangeRow[]): CadChangeRow[] {
  const left = new Map<string, number>()
  for (const row of others) left.set(whole(row), (left.get(whole(row)) ?? 0) + 1)
  return rows.filter((row) => {
    const count = left.get(whole(row)) ?? 0
    if (count > 0) left.set(whole(row), count - 1)
    return count === 0
  })
}

export interface RowDifference {
  gone: CadChangeRow[]
  fresh: CadChangeRow[]
}

export function differenceOf(seen: readonly CadChangeRow[], now: readonly CadChangeRow[]): RowDifference {
  const [asked, askedNow] = [seen, now].map((rows) => rows.filter((row) => !followsFromTheChange(row)))
  return { gone: notIn(asked, askedNow), fresh: notIn(askedNow, asked) }
}

export function conflictsOf({ gone, fresh }: RowDifference): CadConflict[] {
  const now = new Map(fresh.map((row) => [place(row), row]))
  const element = ({ guid, type, elementId, field }: CadChangeRow) => ({ guid, type, elementId, field })
  const changed = gone.map((row) => {
    const other = now.get(place(row))
    now.delete(place(row))
    const alreadySo = row.action === 'set' ? row.after : null
    return { ...element(row), seen: row.before ?? null, now: (other ? other.before : alreadySo) ?? null }
  })
  return [...changed, ...[...now.values()].map((row) => ({ ...element(row), seen: null, now: row.before ?? null }))]
}

/** Archicad ties elements together: a door goes with its wall. Then the selection is at fault, not the model. */
export function isTiedTogether({ gone, fresh }: RowDifference, input: CadChangeInput, leftOut: ReadonlySet<string>): boolean {
  const named = (row: CadChangeRow): boolean => row.guid !== null && mentions(input, guidSet([row.guid]))
  const wouldStillHappen = fresh.some((row) => isTouched(row, leftOut))
  const wouldNoLongerHappen = gone.some((row) => row.action === 'delete' && !named(row))
  return wouldStillHappen || wouldNoLongerHappen
}

export const elementName = (one: { type: string | null; elementId: string | null }): string => one.elementId ?? one.type ?? 'an element'

const NAMES_SHOWN = 5
export function namesOf(elements: readonly { type: string | null; elementId: string | null }[]): string {
  const names = [...new Set(elements.map(elementName))]
  const more = names.length - NAMES_SHOWN
  return more > 0 ? `${names.slice(0, NAMES_SHOWN).join(', ')} and ${more} more` : names.join(', ')
}
