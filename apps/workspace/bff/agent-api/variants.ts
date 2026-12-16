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
import { SHELF_WORD, applyShelfWord, shelfChoices, shelfRefusalText } from './shelf-word'

export interface RoutedCall {
  readonly op: AgentOperation
  readonly input: OperationInput
  readonly variant?: string
}

export interface CallRefusal {
  readonly refusal: string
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

export function whereInputIs(op: MergedOperation, variant: string | undefined): string {
  return variant
    ? `describe-operation with { name: "${op.name}", variant: "${variant}" } shows its input.`
    : `describe-operation with { name: "${op.name}", variant } shows the input of one.`
}

function valueRefusal(op: MergedOperation, input: OperationInput, shows: ShownValue): CallRefusal {
  const given = fieldOf(input, op.discriminator)
  const said = given === undefined ? 'needs' : `got ${JSON.stringify(given)} for`
  const refusal = `${op.name} ${said} ${op.discriminator}: one of ${shownValues(op, shows).join(', ')}. ${whereInputIs(op, undefined)}`
  return given === undefined ? { refusal } : { refusal, unknownValue: true }
}

function targetOf(route: AgentOperation): string {
  const params = route.params ? Object.keys(route.params.shape).map((key) => `params.${key}`) : []
  return params.length > 0 ? `; it names what it acts on by ${params.join(' and ')}` : ''
}

function shelfRefusal(op: MergedOperation, variant: string): string {
  const which = `${op.name} with ${op.discriminator} ${variant}`
  const routes = op.variants[variant] as VariantRoutes
  if (isShelfRoutes(routes)) return shelfRefusalText(which, undefined, routes.personal !== undefined)
  return `${which} takes no shelf: leave it out${targetOf(routes)}. ${whereInputIs(op, variant)}`
}

function noPersonalShelf(op: MergedOperation, variant: string, routes: ShelfRoutes): string {
  return `${op.name} with ${op.discriminator} ${variant} has no "${PERSONAL_SHELF}" shelf: name ${shelfChoices(routes.personal !== undefined)}.`
}

function shelfOf(input: OperationInput): string | undefined {
  const shelf = fieldOf(input, 'shelf') ?? input.params?.id
  return typeof shelf === 'string' && shelf.trim() !== '' ? shelf : undefined
}

function routeInput(input: OperationInput, params: Record<string, string> | undefined): OperationInput {
  return {
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
    ...(input.query === undefined ? {} : { query: input.query }),
    ...(input.body === undefined ? {} : { body: input.body }),
    ...(input.ifMatch === undefined ? {} : { ifMatch: input.ifMatch }),
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
  }
}

function withShelfWord(routed: RoutedCall, given: OperationInput, subject: string): RoutedCall | CallRefusal {
  const selector = routed.op.shelfSelector
  if (!selector) return routed
  const applied = applyShelfWord(subject, routed.input, selector, fieldOf(given, SHELF_WORD))
  return 'refusal' in applied ? applied : { ...routed, input: applied }
}

export function routeCall(
  op: DoorOperation,
  input: OperationInput,
  shows: ShownValue = EVERY_VALUE,
): RoutedCall | CallRefusal {
  if (!isMerged(op)) return withShelfWord({ op, input }, input, op.name)
  const variant = valueOf(op, input, shows)
  if (variant === undefined) return valueRefusal(op, input, shows)
  const routes = op.variants[variant] as VariantRoutes
  if (!isShelfRoutes(routes)) {
    if (fieldOf(input, SHELF_WORD) !== undefined && !routes.shelfSelector) return { refusal: shelfRefusal(op, variant) }
    return withShelfWord({ op: routes, input: routeInput(input, input.params), variant }, input, `${op.name} with ${op.discriminator} ${variant}`)
  }
  const shelf = shelfOf(input)
  if (!shelf) return { refusal: shelfRefusal(op, variant) }
  const { id: _id, ...params } = input.params ?? {}
  if (shelf === OFFICE_SHELF) return { op: routes.office, input: routeInput(input, params), variant }
  if (shelf === PERSONAL_SHELF) {
    if (!routes.personal) return { refusal: noPersonalShelf(op, variant, routes) }
    return { op: routes.personal, input: routeInput(input, params), variant }
  }
  return { op: routes.project, input: routeInput(input, { ...params, id: shelf }), variant }
}
