import { type OperationInput, checkedInput } from './dispatch'
import { type Flat, type Place, doorInputOf, flatFieldsGiven, placeOfRouted, shownFieldsOf, subjectOf } from './flat-call'
import { flatFieldsOf } from './flat-input'
import { nearChoice } from './input-coerce'
import { type Fault, IF_MATCH_FIELD, faultsOf } from './input-faults'
import { type Field, type Fields } from './input-fields'
import { isRecord } from './json-record'
import { type Repaired, repairOnce } from './input-repair'
import { foldedName, nearName, wordsOf } from './near-name'
import { type AgentOperation, type DoorOperation, type MergedOperation, OFFICE_SHELF, annotationsOf, isDestructiveVariant, isMerged } from './operation'
import { SHELF_WORD, isShelfValue } from './shelf-word'
import { type CallRefusal, type ShownValue, routeCall } from './variants'

const MOST_ROUNDS = 6

const VALUE_NAMES: ReadonlySet<string> = new Set(['act', 'action', 'view', 'kind', 'set', 'mode', 'type', 'operation', 'op', 'as', 'of', 'from', 'list', 'how', 'check', 'scope', 'variant'])

const SAME_VERB: readonly (readonly string[])[] = [
  ['create', 'add', 'new', 'make', 'open', 'start'],
  ['delete', 'remove', 'erase', 'purge', 'bin', 'trash'],
  ['one', 'get', 'row', 'show', 'read', 'single', 'detail', 'details'],
  ['list', 'all', 'index'],
  ['update', 'change', 'edit', 'modify', 'set'],
]

interface Placed {
  readonly route: AgentOperation
  readonly place: Place
  readonly input: OperationInput
  readonly faults: readonly Fault[]
}

type Judged = { readonly routing: CallRefusal } | Placed

export function judged(op: DoorOperation, given: Flat, shows?: ShownValue): Judged {
  const routed = routeCall(op, given as OperationInput, shows)
  if ('refusal' in routed) return { routing: routed }
  const input = checkedInput(routed.op, routed.input)
  return { route: routed.op, place: placeOfRouted(op, routed), input, faults: faultsOf(routed.op, input) }
}

function sceneFields(route: AgentOperation, place: Place, input: OperationInput): Fields {
  const known = new Map<string, Field>(shownFieldsOf(route, place, input))
  if (route.ifMatchHeader) known.set('ifMatch', IF_MATCH_FIELD)
  return { known, open: flatFieldsOf(route, input).open }
}

export function repairedFields(route: AgentOperation, place: Place, input: OperationInput, faults: readonly Fault[]): (Omit<Repaired, 'flat'> & { input: Flat }) | null {
  const given = flatFieldsGiven(route, place, input)
  if (!given) return null
  const scene = { fields: sceneFields(route, place, input), subject: subjectOf(place), ...(place.variant === undefined ? {} : { chosen: place.variant }) }
  const repaired = repairOnce(scene, given.fields, faults)
  return repaired && { advice: repaired.advice, input: doorInputOf(place, { ...given, fields: repaired.flat }) }
}

const SLOTS = ['params', 'query', 'body'] as const

interface Found {
  readonly key: string
  readonly value: unknown
  readonly rest: Flat
}

function everyField(given: Flat): Found[] {
  const top = Object.entries(given).map(([key, value]): Found => ({ key, value, rest: Object.fromEntries(Object.entries(given).filter(([name]) => name !== key)) }))
  const inner = SLOTS.flatMap((slot) => {
    const held = given[slot]
    if (!isRecord(held)) return []
    return Object.entries(held).map(([key, value]): Found => ({ key, value, rest: { ...given, [slot]: Object.fromEntries(Object.entries(held).filter(([name]) => name !== key)) } }))
  })
  return [...top, ...inner]
}

const destroys = (op: MergedOperation, value: string): boolean => isDestructiveVariant(op.variants[value] as MergedOperation['variants'][string])

function nearValue(op: MergedOperation, given: string, values: readonly string[]): string | undefined {
  const near = nearName(given, values) ?? nearChoice(given, values.filter((value) => !destroys(op, value)))
  if (near !== undefined) return near
  const own = new Set(wordsOf(op.name))
  const said = wordsOf(given).filter((word) => !own.has(word))
  const same = values.filter((value) => wordsOf(value).join(' ') === said.join(' '))
  if (same.length === 1) return same[0]
  const verbs = SAME_VERB.filter((group) => said.length === 1 && group.includes(said[0] as string))
  const meant = values.filter((value) => verbs.some((group) => group.includes(value)))
  return meant.length === 1 ? meant[0] : undefined
}

function valueFromFields(op: MergedOperation, given: Flat, values: readonly string[]): Flat | null {
  const { [op.discriminator]: _value, ...fields } = given
  const named = Object.keys(fields).length
  const fitting = values.filter((value) => {
    if (destroys(op, value)) return false
    const result = judged(op, { ...fields, [op.discriminator]: value })
    return 'faults' in result && result.faults.length === 0 && named >= (annotationsOf(result.route).readOnlyHint ? 1 : 2)
  })
  return fitting.length === 1 ? { [op.discriminator]: fitting[0], ...fields } : null
}

function repairedValue(op: MergedOperation, given: Flat, shows: ShownValue): Flat | null {
  const values = Object.keys(op.variants).filter(shows)
  const held = given[op.discriminator]
  if (held !== undefined) {
    const near = typeof held === 'string' ? nearValue(op, held, values) : undefined
    return near === undefined ? null : { ...given, [op.discriminator]: near }
  }
  const elsewhere = everyField(given).flatMap(({ key, value, rest }) => {
    const named = key === op.discriminator || VALUE_NAMES.has(foldedName(key))
    const near = named && typeof value === 'string' ? nearValue(op, value, values) : undefined
    return near === undefined ? [] : [{ [op.discriminator]: near, ...rest }]
  })
  return elsewhere.length === 1 ? (elsewhere[0] as Flat) : elsewhere.length > 1 ? null : valueFromFields(op, given, values)
}

const lacksWhatItNeeds = (faults: readonly Fault[]): boolean => faults.some(({ kind }) => kind === 'missing')

function withFittingValue(op: DoorOperation, given: Flat, shows: ShownValue): Flat {
  if (!isMerged(op) || (given[op.discriminator] ?? op.defaultValue) !== op.defaultValue) return given
  const result = judged(op, given, shows)
  if (!('faults' in result) || !lacksWhatItNeeds(result.faults)) return given
  return valueFromFields(op, given, Object.keys(op.variants).filter(shows)) ?? given
}

const SHELF_NAMES: ReadonlySet<string> = new Set(['shelf', 'projectid', 'project', 'scope', 'shelfid'])

function repairedShelf(given: Flat): Flat | null {
  const named = everyField(given).filter(({ key }) => SHELF_NAMES.has(foldedName(key)))
  const good = named.find(({ value }) => isShelfValue(value))
  const office = named.find(({ value }) => value === 'office')
  const { value } = good ?? office ?? {}
  if (value === undefined || named.some((other) => other.value !== value && (isShelfValue(other.value) || other.value === 'office'))) return null
  const rest = named.reduce<Flat>((left, { key }) => everyField(left).find((found) => found.key === key)?.rest ?? left, given)
  return { ...rest, [SHELF_WORD]: good ? value : OFFICE_SHELF }
}

const EVERY: ShownValue = () => true

export function repairedRouting(op: DoorOperation, given: Flat, trouble: CallRefusal, shows: ShownValue = EVERY): Flat | null {
  if (trouble.about === 'value') return isMerged(op) ? repairedValue(op, given, shows) : null
  return trouble.about === 'shelf' ? repairedShelf(given) : null
}

export interface Correction {
  readonly input: Flat | null
  readonly advice: ReadonlyMap<string, string>
}

const NO_ADVICE: ReadonlyMap<string, string> = new Map()

function laidOut({ route, place, input }: Placed): Flat | null {
  const given = flatFieldsGiven(route, place, input)
  return given && doorInputOf(place, given)
}

export function corrected(op: DoorOperation, given: Flat, shows: ShownValue = EVERY): Correction {
  let current = withFittingValue(op, given, shows)
  let advice: ReadonlyMap<string, string> | null = null
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const result = judged(op, current, shows)
    if ('faults' in result && result.faults.length === 0) return { input: laidOut(result) ?? current, advice: advice ?? NO_ADVICE }
    const next = 'routing' in result ? { input: repairedRouting(op, current, result.routing, shows), advice: NO_ADVICE } : repairedFields(result.route, result.place, result.input, result.faults)
    advice ??= next?.advice ?? NO_ADVICE
    if (!next?.input || JSON.stringify(next.input) === JSON.stringify(current)) break
    current = next.input
  }
  return { input: null, advice: advice ?? NO_ADVICE }
}
