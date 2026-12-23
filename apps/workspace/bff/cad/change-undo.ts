import { elementOf, guidKey, guidOf, guidSet, withoutElements } from './change-selection'
import { titleOf, type TitledChange } from './change-title'
import type { CadTrail } from './take-back-wire'
import { cadSettableSchema, type CadChangeInput, type CadChangeOutcome, type CadChangeRow, type CadConflict } from './wire'

type Step = CadChangeInput['steps'][number]
type Fields = Record<string, unknown>

/** An element as `elements_get_details_of_elements` describes it, by GUID. Its fields go by the names the modifying commands take. */
export type ElementStates = ReadonlyMap<string, Fields>

const DELETE_ELEMENTS = 'elements_delete_elements'
const SET_DETAILS = 'elements_set_details_of_elements'
const MODIFY_WALLS = 'elements_modify_walls'
const addsToProject = (step: Step): boolean => step.command.startsWith('attributes_create_')
const creates = (step: Step): boolean => step.command.startsWith('elements_create_') || addsToProject(step)
const modifies = (step: Step): boolean => step.command === SET_DETAILS || step.command.startsWith('elements_modify_')

const STRUCTURE_FIELDS = ['structureType', 'compositeId', 'buildingMaterialId', 'profileId', 'thickness']
const FIELDS_OF_STRUCTURE: Readonly<Record<string, readonly string[]>> = {
  Basic: ['structureType', 'buildingMaterialId', 'thickness'],
  Composite: ['structureType', 'compositeId'],
  Profile: ['structureType', 'profileId'],
}
const HEIGHT_FIELDS = ['height', 'relativeTopStory', 'topOffset', 'bottomOffset']
const HOW_NOT_WHAT = new Set(['keepPosition'])
const UNDO_TITLE_LENGTH = 100
const TOLERANCE = 1e-6

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (step: Step): [string, unknown[]] | null => {
  const lists = Object.entries(step.params).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
  return lists.length === 1 ? lists[0] : null
}

function fieldOf(state: Fields, name: string): unknown {
  const details = isRecord(state.details) ? state.details : {}
  if (name === 'thickness' && details.thickness === undefined && details.begThickness === details.endThickness) return details.begThickness
  return details[name] ?? state[name]
}

function writtenIn(step: Step, item: unknown): Fields {
  const { elementId: _element, ...fields } = isRecord(item) ? item : {}
  if (step.command !== SET_DETAILS) return fields
  const { typeSpecificDetails, ...common } = isRecord(fields.details) ? fields.details : {}
  return { ...common, ...(isRecord(typeSpecificDetails) ? typeSpecificDetails : {}) }
}

/** Fields that only make sense together go back together: a composite with the structure it belongs to, a height with the story it hangs on. */
function fieldsToRestore(command: string, written: Fields, state: Fields): readonly string[] | null {
  const names = Object.keys(written).filter((name) => !HOW_NOT_WHAT.has(name))
  const touches = (group: readonly string[]) => names.some((name) => group.includes(name))
  const rest = names.filter((name) => !STRUCTURE_FIELDS.includes(name) && !HEIGHT_FIELDS.includes(name))
  const structure = touches(STRUCTURE_FIELDS) ? FIELDS_OF_STRUCTURE[String(fieldOf(state, 'structureType'))] : []
  if (!structure) return null
  if (!touches(HEIGHT_FIELDS)) return [...rest, ...structure]
  const hangsOnStory = Boolean(fieldOf(state, 'relativeTopStory'))
  if (command === MODIFY_WALLS) return [...rest, ...structure, ...(hangsOnStory ? ['relativeTopStory', 'topOffset', 'bottomOffset'] : ['height', 'bottomOffset'])]
  return hangsOnStory ? null : [...rest, ...structure, ...names.filter((name) => HEIGHT_FIELDS.includes(name))]
}

function formerItem(step: Step, item: unknown, states: ElementStates): Fields | null {
  const guid = guidOf(item)
  const state = guid ? states.get(guidKey(guid)) : undefined
  if (!guid || !state) return null
  const written = writtenIn(step, item)
  const names = fieldsToRestore(step.command, written, state)
  if (!names || names.length === 0) return null
  const former = Object.fromEntries(names.map((name) => [name, fieldOf(state, name)]))
  if (Object.values(former).some((value) => value === undefined || value === null)) return null
  if (written.keepPosition !== undefined) former.keepPosition = written.keepPosition
  const elementId = { guid }
  if (step.command !== SET_DETAILS) return { elementId, ...former }
  const common = Object.fromEntries(Object.entries(former).filter(([name]) => name === 'keepPosition' || (isRecord(state) && name in state)))
  const specific = Object.fromEntries(Object.entries(former).filter(([name]) => !(name in common)))
  return { elementId, details: { ...common, ...(Object.keys(specific).length > 0 ? { typeSpecificDetails: specific } : {}) } }
}

export function elementsToRemember(steps: readonly Step[]): string[] | null {
  if (!steps.every((step) => creates(step) || modifies(step))) return null
  const guids = steps.filter(modifies).flatMap((step) => listOf(step)?.[1].map(guidOf) ?? [null])
  return guids.includes(null) ? null : [...new Map((guids as string[]).map((guid) => [guidKey(guid), guid])).values()]
}

export function undoStepsFor(steps: readonly Step[], states: ElementStates): Step[] | null {
  const undone = steps
    .filter(modifies)
    .reverse()
    .map((step): Step | null => {
      const list = listOf(step)
      const items = list?.[1].map((item) => formerItem(step, item, states)) ?? []
      return list && items.length > 0 && !items.includes(null) ? { command: step.command, params: { ...step.params, [list[0]]: items } } : null
    })
  return undone.includes(null) ? null : (undone as Step[])
}

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function sameValue(one: unknown, other: unknown): boolean {
  if (typeof one === 'number' && typeof other === 'number') return Math.abs(one - other) <= TOLERANCE * Math.max(1, Math.abs(one))
  if (typeof one === 'string' && typeof other === 'string') return one === other || (GUID.test(one) && guidKey(one) === guidKey(other))
  if (Array.isArray(one) && Array.isArray(other)) return one.length === other.length && one.every((value, at) => sameValue(value, other[at]))
  if (isRecord(one) && isRecord(other)) return Object.entries(one).every(([key, value]) => sameValue(value, other[key]))
  return (one ?? null) === (other ?? null)
}

function valuesWritten(steps: readonly Step[]): Map<string, Fields> {
  const written = new Map<string, Fields>()
  for (const step of steps.filter(modifies)) {
    for (const item of listOf(step)?.[1] ?? []) {
      const guid = elementOf(item)
      if (guid) written.set(guid, { ...written.get(guid), ...writtenIn(step, item) })
    }
  }
  return written
}

const holds = (state: Fields, values: Fields | undefined): boolean =>
  values !== undefined && Object.entries(values).every(([name, value]) => HOW_NOT_WHAT.has(name) || sameValue(value, fieldOf(state, name)))

export interface StepsNow {
  /** Elements that hold neither what the change wrote nor what they had before it: somebody edited them since. */
  edited: string[]
  allFormer: boolean
}

export function stepsNow(applied: readonly Step[], undo: readonly Step[], states: ElementStates): StepsNow {
  const after = valuesWritten(applied)
  const former = valuesWritten([...undo].reverse())
  const guids = [...former.keys()]
  const isFormer = (guid: string) => holds(states.get(guid) ?? {}, former.get(guid))
  return {
    edited: guids.filter((guid) => !isFormer(guid) && !holds(states.get(guid) ?? {}, after.get(guid))),
    allFormer: guids.every(isFormer),
  }
}

export const NOT_REVERTIBLE = {
  not_applied: 'Only an applied change can be taken back, and only once.',
  deleted_elements: 'It deleted elements, and a deleted element cannot be brought back from here.',
  former_values_unknown: 'The values from before the change are not all known.',
} as const
export type NotRevertible = keyof typeof NOT_REVERTIBLE

export const isOnUndoList = ({ trail }: { trail: CadTrail | null }): boolean => (trail?.steps.length ?? 0) > 0

export interface AppliedChange {
  title: string
  input: CadChangeInput
  changes: CadChangeRow[]
  leftOutRows: CadChangeRow[]
  undoSteps: CadChangeInput['steps'] | null
  outcome: CadChangeOutcome | null
}

export interface Inverse {
  input: CadChangeInput
  applied: Step[]
  undo: Step[]
  created: string[]
}

const written = (value: unknown): unknown => (Array.isArray(value) ? value.map(String) : value)

export const revertTitle = (change: TitledChange): string => `↩ ${titleOf(change)}`.slice(0, UNDO_TITLE_LENGTH)

export function inverseOf(change: AppliedChange): Inverse | NotRevertible {
  const rows = change.changes.filter((row) => !row.kept)
  const titled = revertTitle(change)
  if ([...rows, ...(change.outcome?.alsoChanged ?? [])].some((row) => row.action === 'delete')) return 'deleted_elements'
  const properties = rows
    .filter((row) => row.action === 'set')
    .map(({ guid, field, before, beforeStatus }) => {
      if (beforeStatus && beforeStatus !== 'own') return { guid, property: field, useDefault: true as const }
      return { guid, property: field, value: cadSettableSchema.safeParse(written(before)).data }
    })
  const created = rows.filter((row) => row.action === 'create').map((row) => row.guid)
  if (properties.length > 0 && change.input.properties.length === 0) return 'former_values_unknown'
  if (created.includes(null) || properties.some((one) => !one.guid || !one.property || (!('useDefault' in one) && one.value === undefined))) return 'former_values_unknown'
  const leftOut = guidSet(change.leftOutRows.flatMap((row) => row.guid ?? []))
  const applied = withoutElements(change.input, leftOut)
  if (applied === 'inseparable') return 'former_values_unknown'
  const onlyKnown = applied.steps.every((step) => creates(step))
  const restored = onlyKnown ? { ...applied, steps: [] } : change.undoSteps && withoutElements({ ...applied, steps: change.undoSteps }, leftOut)
  if (!restored || restored === 'inseparable') return 'former_values_unknown'
  if (applied.steps.some((step) => creates(step) && !addsToProject(step)) && created.length === 0) return 'former_values_unknown'
  const removal = created.length > 0 ? [{ command: DELETE_ELEMENTS, params: { elements: created.map((guid) => ({ elementId: { guid } })) } }] : []
  const steps = [...restored.steps, ...removal]
  if (properties.length + steps.length === 0) return 'former_values_unknown'
  return {
    input: { title: titled, properties: properties as CadChangeInput['properties'], steps },
    applied: applied.steps,
    undo: restored.steps,
    created: created as string[],
  }
}

type Reverted = Pick<AppliedChange, 'changes' | 'outcome'>

export function changedAlongAndNotRestored(change: Reverted, revert: Reverted | undefined): string[] {
  if (!revert?.changes.length) return []
  const back = new Set([...revert.changes, ...(revert.outcome?.alsoChanged ?? [])].map(settingKey))
  const along = (change.outcome?.alsoChanged ?? []).filter((row) => !back.has(settingKey(row)))
  return [...new Set(along.flatMap(({ field }) => field ?? []))]
}

const settingKey = (row: Pick<CadChangeRow, 'guid' | 'field'>): string => JSON.stringify([row.guid && guidKey(row.guid), row.field])

export function editedSince(change: Pick<AppliedChange, 'changes'>, inverse: Inverse, wouldChange: readonly CadChangeRow[], now: StepsNow): CadConflict[] {
  const set = new Map(change.changes.filter((row) => row.action === 'set').map((row) => [settingKey(row), row]))
  const byGuid = new Map(change.changes.flatMap((row) => (row.guid ? [[guidKey(row.guid), row] as const] : [])))
  const created = guidSet(inverse.created)
  const element = ({ guid, type, elementId }: CadChangeRow) => ({ guid, type, elementId })
  const values = wouldChange.flatMap((row): CadConflict[] => {
    if (row.action === 'delete') return row.guid && created.has(guidKey(row.guid)) ? [] : [{ ...element(row), field: null, seen: null, now: null }]
    const applied = row.action === 'set' ? set.get(settingKey(row)) : undefined
    return !applied || sameValue(applied.after, row.before) ? [] : [{ ...element(row), field: row.field, seen: applied.after, now: row.before ?? null }]
  })
  const elements = now.edited.map((guid): CadConflict => {
    const row = byGuid.get(guid)
    return { guid, type: row?.type ?? null, elementId: row?.elementId ?? null, field: null, seen: null, now: null }
  })
  return [...values, ...elements]
}
