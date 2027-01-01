import { followsFromTheChange } from '@/lib/cad/change-selection'
import {
  CAD_CLOSED_STATES,
  type CadChangeRow,
  type CadChangeView,
  type CadConflict,
  type CadOutdatedZone,
  type CadTouched,
} from '@/lib/cad/wire'
import type { Composites } from './composites'
import type { StoryPlan } from './plan-shapes'

export type ChangeOnCard = CadChangeView

export interface ChangeDecision
  extends Pick<
    CadChangeView,
    'reason' | 'leftOut' | 'leftOutByPerson' | 'revertible' | 'revertedBy' | 'rehearsed' | 'unrehearsed' | 'takeBack' | 'stays'
  > {
  plan: StoryPlan | null
  composites: Composites
  alsoChanged: CadChangeRow[]
  conflicts: CadConflict[]
  /** Elements that could not be read back after the change; null when nobody can name them. */
  unconfirmed: string[] | null
  missing: number
  zones: Record<'planned' | 'following' | 'updated' | 'left', readonly CadOutdatedZone[]>
}

function zonesOf({ outcome, outdatedZones }: ChangeOnCard): ChangeDecision['zones'] {
  const behind = outcome?.outdatedZones ?? outdatedZones
  const follow = outcome?.zonesFollow === true
  return {
    planned: outdatedZones,
    following: follow ? behind : [],
    updated: outcome?.updatedZones ?? [],
    left: follow ? [] : behind,
  }
}

export function decisionOf(change: ChangeOnCard): ChangeDecision {
  const { outcome, picture, reason, leftOut, leftOutByPerson, revertible, revertedBy } = change
  const unconfirmed =
    outcome?.notConfirmed || outcome?.missed
      ? elementsIn([...(outcome.notConfirmed ?? []), ...(outcome.missed ?? [])])
      : null
  const { elements, confirmedElements } = outcome ?? {}
  return {
    reason,
    leftOut,
    leftOutByPerson,
    revertible,
    revertedBy,
    rehearsed: change.rehearsed,
    unrehearsed: change.unrehearsed,
    takeBack: change.takeBack,
    stays: change.stays,
    plan: picture?.plan?.shapes.length ? picture.plan : null,
    composites: picture?.composites ?? {},
    alsoChanged: outcome?.alsoChanged ?? [],
    conflicts: outcome?.conflicts ?? [],
    unconfirmed,
    missing:
      elements !== undefined && confirmedElements !== undefined
        ? elements - confirmedElements
        : (unconfirmed?.length ?? 0),
    zones: zonesOf(change),
  }
}

function elementsIn(rows: readonly { guid: string | null }[]): string[] | null {
  if (rows.some(({ guid }) => guid === null)) return null
  return [...new Set(rows.flatMap(({ guid }) => (guid ? [guid] : [])))]
}

export function reachedBy({ unrehearsed }: Pick<ChangeOnCard, 'unrehearsed'>): Map<CadTouched['does'], string[]> {
  const found = new Map<CadTouched['does'], string[]>()
  for (const { does, what } of unrehearsed.flatMap(({ touches }) => touches ?? [])) {
    const there = found.get(does) ?? []
    if (!there.includes(what)) found.set(does, [...there, what])
  }
  return found
}

/** What pressing the button does where no element changes: steps that run, or only plans that are published. */
export function onlyRuns({ changes, unrehearsed }: Pick<ChangeOnCard, 'changes' | 'unrehearsed'>): 'steps' | 'publish' | null {
  if (unrehearsed.length === 0 || changes.some(({ guid, type }) => guid !== null || type !== null)) return null
  const touches = unrehearsed.map((step) => step.touches ?? [])
  return touches.every((each) => each.length > 0 && each.every(({ does }) => does === 'publishes')) ? 'publish' : 'steps'
}

export const replacesFormula = (row: CadChangeRow): boolean =>
  row.beforeStatus === 'calculated' && row.afterStatus === 'own'

export type Closed = (typeof CAD_CLOSED_STATES)[number]

export const closedOf = ({ status }: Pick<ChangeOnCard, 'status'>): Closed | null =>
  CAD_CLOSED_STATES.find((closed) => closed === status) ?? null

export const canTakeOut = (row: CadChangeRow): row is CadChangeRow & { guid: string } =>
  row.guid !== null && row.action !== 'create' && !followsFromTheChange(row)

const isLeftOut = (row: CadChangeRow, without: ReadonlySet<string>): boolean =>
  row.guid !== null && without.has(row.guid) && (canTakeOut(row) || followsFromTheChange(row))

export const keptRows = (
  rows: readonly CadChangeRow[],
  without: ReadonlySet<string>
): CadChangeRow[] => rows.filter((row) => !isLeftOut(row, without))

export type Ticked = 'all' | 'some' | 'none'

export function tickedOf(rows: readonly CadChangeRow[], without: ReadonlySet<string>): Ticked {
  const guids = rows.filter(canTakeOut).map((row) => row.guid)
  const out = guids.filter((guid) => without.has(guid)).length
  return out === 0 ? 'all' : out === guids.length ? 'none' : 'some'
}

/** Elements of the proposal that look unlike the others. They are part of it like any other. */
export function unlikeOthers(change: ChangeOnCard): string[] {
  const guids = new Set(change.changes.filter(canTakeOut).map((row) => row.guid))
  return change.picture?.unlike?.filter((guid) => guids.has(guid)) ?? []
}

const RUNNING_NUMBER = /[\d\s._-]+/g
const lettersOf = ({ elementId }: CadChangeRow): string => (elementId ?? '').replace(RUNNING_NUMBER, '').toUpperCase()

export interface Which {
  names: readonly string[]
  more: number
  part: string | null
}

export type UnlikeBy =
  | { by: 'values'; field: string; values: readonly { value: unknown; which: Which }[]; others: number }
  | { by: 'field'; field: string; others: number; which: Which }
  | { by: 'thickness'; which: Which }
  | { by: 'part'; part: string }
  | { by: 'name'; example: string }
  | { by: 'unsaid'; which: Which }

const VALUES_NAMED = 3
const ELEMENTS_NAMED = 3

function whichOf(own: readonly CadChangeRow[], rest: readonly CadChangeRow[]): Which {
  const names = [...new Set(own.flatMap(({ elementId }) => (elementId ? [elementId] : [])))]
  const parts = new Set(own.map(({ part }) => part ?? ''))
  const [part] = parts
  const theirs = usual(rest.map((row) => row.part ?? ''))
  return { names: names.slice(0, ELEMENTS_NAMED), more: Math.max(0, names.length - ELEMENTS_NAMED), part: parts.size === 1 && part && part !== theirs ? part : null }
}

const usual = (values: readonly string[]): string | null => {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  const [first] = [...counts].sort(([, a], [, b]) => b - a)
  return first && first[1] * 2 > values.length ? first[0] : null
}

export function unlikeBy({ changes }: Pick<ChangeOnCard, 'changes'>, unlike: readonly string[]): UnlikeBy {
  const apart = new Set(unlike)
  const asked = changes.filter((row) => !followsFromTheChange(row))
  const own = asked.filter(({ guid }) => guid && apart.has(guid))
  const types = new Set(own.map(({ type }) => type))
  const rest = asked.filter(({ guid, type }) => guid && !apart.has(guid) && types.has(type))
  const differs = (of: (row: CadChangeRow) => string): boolean => {
    const most = usual(rest.map(of))
    return most !== null && own.length > 0 && own.every((row) => of(row) !== most)
  }
  const print = (row: CadChangeRow): string => JSON.stringify(row.before ?? null)
  const fields = new Set(own.flatMap(({ field }) => (field ? [field] : [])))
  for (const field of fields) {
    const of = (rows: CadChangeRow[]): CadChangeRow[] => rows.filter((row) => row.field === field)
    const most = usual(of(rest).map(print))
    const values = of(own).map(print)
    if (most === null || values.length < own.length / fields.size || values.includes(most)) continue
    const told = [...new Set(of(own).map(({ before }) => before))].filter((before) => before !== '' && before != null)
    const others = new Set(of(rest).map(({ guid }) => guid)).size
    const withValue = (value: unknown): Which => whichOf(of(own).filter((row) => print(row) === JSON.stringify(value ?? null)), rest)
    return told.length === new Set(values).size && told.length <= VALUES_NAMED
      ? { by: 'values', field, values: told.map((value) => ({ value, which: withValue(value) })), others }
      : { by: 'field', field, others, which: whichOf(own, rest) }
  }
  if (own.every(({ section }) => section) && differs(({ section }) => String(section?.before?.thickness)))
    return { by: 'thickness', which: whichOf(own, rest) }
  const { part } = whichOf(own, rest)
  if (part && differs((row) => row.part ?? '')) return { by: 'part', part }
  const named = own.find(({ elementId }) => elementId)
  return named?.elementId && differs(lettersOf) ? { by: 'name', example: named.elementId } : { by: 'unsaid', which: whichOf(own, rest) }
}

const HOSTS: ReadonlySet<string | null> = new Set(['Wall', 'CurtainWall', 'Slab', 'Roof', 'Shell'])
const OPENINGS: ReadonlySet<string | null> = new Set(['Window', 'Door', 'Opening', 'Skylight'])
const NOTES: ReadonlySet<string | null> = new Set(['Label', 'Dimension'])

export const onlyNotesAreNew = (rows: readonly CadChangeRow[]): boolean => rows.every(({ action, type }) => action !== 'create' || NOTES.has(type))

export interface AlsoChanged {
  /** Openings in a changed wall, slab or roof, and notes at an element: they go where it goes. */
  followed: CadChangeRow[]
  moreOfTheChangedElements: CadChangeRow[]
  unexpected: CadChangeRow[]
}

export function alsoChangedOf(change: ChangeOnCard): AlsoChanged {
  const hosted = change.changes.some(({ type }) => HOSTS.has(type))
  const follows = ({ type, action }: CadChangeRow): boolean =>
    (action === 'modify' || action === 'set') && (NOTES.has(type) || (hosted && OPENINGS.has(type)))
  const changed = new Set(change.changes.flatMap(({ guid }) => guid ?? []))
  const isOwn = ({ guid, field }: CadChangeRow): boolean => field !== null && guid !== null && changed.has(guid)
  const { alsoChanged } = decisionOf(change)
  const others = alsoChanged.filter((row) => !isOwn(row))
  return {
    followed: others.filter(follows),
    moreOfTheChangedElements: alsoChanged.filter(isOwn),
    unexpected: others.filter((row) => !follows(row)),
  }
}
