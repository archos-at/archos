import type { OperationInput } from './dispatch'
import {
  type AgentOperation,
  type DoorOperation,
  type MergedOperation,
  OFFICE_SHELF,
  PERSONAL_SHELF,
  type ShelfKind,
  type ShelfRoutes,
  type VariantRoutes,
  isMerged,
  isShelfRoutes,
  shelvesOf,
} from './operation'
import { PROJECT_ID, placeFields, withStrayField } from './flat-input'
import { isObject } from './input-fields'
import { SHELF_WORD, applyShelfWord, isShelfValue, shelfChoices, shelfRefusalText, twoShelves, withProjectAsShelf } from './shelf-word'

export interface RoutedCall {
  readonly op: AgentOperation
  readonly input: OperationInput
  readonly variant?: string
}

export interface CallRefusal {
  readonly refusal: string
  readonly about: 'value' | 'shelf' | 'twice'
  readonly unknownValue?: true
}

export type ShownValue = (value: string) => boolean

const EVERY_VALUE: ShownValue = () => true

export interface VariantOfRoute {
  readonly operation: string
  readonly variant: string
  readonly shelf?: ShelfKind
}

export function mergeOperations<const N extends string, const V extends Readonly<Record<string, VariantRoutes>>>(
  op: MergedOperation<N, V>,
): MergedOperation<N, V> {
  return op
}

export function variantKey(operation: string, variant: string): string {
  return `${operation}#${variant}`
}

function shownValues(op: MergedOperation, shows: ShownValue): string[] {
  return Object.keys(op.variants).filter(shows)
}

export function variantsOfRoutes(merged: readonly MergedOperation[]): ReadonlyMap<string, VariantOfRoute> {
  const found = new Map<string, VariantOfRoute>()
  for (const op of merged) {
    for (const [variant, routes] of Object.entries(op.variants)) {
      const entries: [AgentOperation, VariantOfRoute][] = isShelfRoutes(routes)
        ? shelvesOf(routes).map(([shelf, route]): [AgentOperation, VariantOfRoute] => [route, { operation: op.name, variant, shelf }])
        : [[routes, { operation: op.name, variant }]]
      for (const [route, of] of entries) {
        if (found.has(route.name)) throw new Error(`${route.name} is a variant of two operations`)
        found.set(route.name, of)
      }
    }
  }
  return found
}

function fieldOf(input: OperationInput, key: string): unknown {
  return (input as Readonly<Record<string, unknown>>)[key]
}

export function valueOf(op: MergedOperation, input: OperationInput, shows: ShownValue = EVERY_VALUE): string | undefined {
  const given = fieldOf(input, op.discriminator)
  const value = given === undefined ? op.defaultValue : given
  return typeof value === 'string' && Object.hasOwn(op.variants, value) && shows(value) ? value : undefined
}

function whereInputIs(op: MergedOperation): string {
  return `describe-operation with { name: "${op.name}", variant } shows the input of one.`
}

function valueRefusal(op: MergedOperation, input: OperationInput, shows: ShownValue): CallRefusal {
  const given = fieldOf(input, op.discriminator)
  const said = given === undefined ? 'needs' : `got ${JSON.stringify(given)} for`
  const values = shownValues(op, shows)
  const refusal =
    values.length > 0
      ? `${op.name} ${said} ${op.discriminator}: one of ${values.join(', ')}. ${whereInputIs(op)}`
      : `${op.name} is not offered here`
  return given === undefined ? { refusal, about: 'value' } : { refusal, about: 'value', unknownValue: true }
}

function noPersonalShelf(op: MergedOperation, variant: string, routes: ShelfRoutes): string {
  return `${op.name} ${op.discriminator} ${variant} has no "${PERSONAL_SHELF}" shelf: name ${shelfChoices(routes.personal !== undefined)}.`
}

type Given = Readonly<Record<string, unknown>>

const without = (given: Given, ...names: readonly string[]): Given =>
  Object.fromEntries(Object.entries(given).filter(([name]) => !names.includes(name)))

function placedOn(op: AgentOperation, sent: Given, subject: string, variant?: string): RoutedCall | CallRefusal {
  const given = op.shelfSelector ? withProjectAsShelf(sent) : sent
  const named = variant === undefined ? {} : { variant }
  const placed = placeFields(op, op.shelfSelector ? without(given, SHELF_WORD) : given)
  if ('twice' in placed) return { refusal: `${subject} got "${placed.twice}" twice, with different values: send it once`, about: 'twice' }
  if (!op.shelfSelector) return { op, input: placed.input, ...named }
  const applied = applyShelfWord(subject, placed.input, op.shelfSelector, given[SHELF_WORD])
  return 'refusal' in applied ? { ...applied, about: 'shelf' } : { op, input: applied, ...named }
}

interface ShelfNamed {
  readonly shelf: string | undefined
  readonly rest: Given
}

const SHELF_IDS = [PROJECT_ID, 'id'] as const

function shelfNamedIn(given: Given): ShelfNamed {
  const params = isObject(given.params) ? given.params : {}
  const ids = SHELF_IDS.flatMap((name) => [given[name], params[name]].flatMap((id) => (id === undefined ? [] : [{ name, id }])))
  const shelf = given[SHELF_WORD] ?? ids[0]?.id
  const strays = Object.fromEntries(ids.filter(({ id }) => id !== shelf).map(({ name, id }) => [name, id]))
  const inner = without(params, ...SHELF_IDS)
  const rest = {
    ...without(given, SHELF_WORD, 'params', ...SHELF_IDS),
    ...(Object.keys(inner).length > 0 ? { params: inner } : {}),
    ...strays,
  }
  return { shelf: typeof shelf === 'string' && shelf.trim() !== '' ? shelf.trim() : undefined, rest }
}

function placedOnShelf(op: MergedOperation, routes: ShelfRoutes, given: Given, variant: string): RoutedCall | CallRefusal {
  const subject = `${op.name} ${op.discriminator} ${variant}`
  const { shelf, rest } = shelfNamedIn(withProjectAsShelf(given))
  if (!isShelfValue(shelf)) return { refusal: shelfRefusalText(subject, shelf, routes.personal !== undefined), about: 'shelf' }
  if (shelf === OFFICE_SHELF) return placedOn(routes.office, rest, subject, variant)
  if (shelf === PERSONAL_SHELF) {
    return routes.personal ? placedOn(routes.personal, rest, subject, variant) : { refusal: noPersonalShelf(op, variant, routes), about: 'shelf' }
  }
  const { id, [PROJECT_ID]: other, ...others } = rest
  if (other !== undefined) return { refusal: twoShelves(subject, shelf, `another ${PROJECT_ID}`), about: 'shelf' }
  const routed = placedOn(routes.project, others, subject, variant)
  if ('refusal' in routed) return routed
  const input = { ...routed.input, params: { ...routed.input.params, id: shelf } }
  return { ...routed, input: id === undefined ? input : withStrayField(routes.project, input, 'id', id) }
}

export function routeCall(
  op: DoorOperation,
  given: OperationInput,
  shows: ShownValue = EVERY_VALUE,
): RoutedCall | CallRefusal {
  if (!isMerged(op)) return placedOn(op, given as Given, op.name)
  const variant = valueOf(op, given, shows)
  if (variant === undefined) return valueRefusal(op, given, shows)
  const routes = op.variants[variant] as VariantRoutes
  const fields = without(given as Given, op.discriminator)
  if (isShelfRoutes(routes)) return placedOnShelf(op, routes, fields, variant)
  return placedOn(routes, fields, `${op.name} ${op.discriminator} ${variant}`, variant)
}
