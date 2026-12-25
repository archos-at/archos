import type { OperationInput } from './dispatch'
import { type FlatField, PROJECT_ID, flatFieldsOf, laidFlat } from './flat-input'
import { isObject } from './input-fields'
import {
  type AgentOperation,
  type DoorOperation,
  type MergedOperation,
  type ShelfKind,
  type VariantRoutes,
  isMerged,
  isShelfRoutes,
  shelfArgumentOf,
  shelvesOf,
} from './operation'
import { SHELF_WORD, oldShelfOf } from './shelf-word'
import type { RoutedCall } from './variants'

export type Flat = Record<string, unknown>

export interface Place {
  readonly op: DoorOperation
  readonly variant?: string
  readonly shelf?: ShelfKind
}

const OLD_SHELF_FIELDS = ['scope', 'projectId'] as const

export function placeOfRouted(op: DoorOperation, routed: RoutedCall): Place {
  if (!isMerged(op) || routed.variant === undefined) return { op }
  const routes = op.variants[routed.variant] as VariantRoutes
  const shelf = isShelfRoutes(routes) ? shelvesOf(routes).find(([, route]) => route === routed.op)?.[0] : undefined
  return { op, variant: routed.variant, shelf }
}

export function subjectOf({ op, variant }: Place): string {
  return isMerged(op) && variant !== undefined ? `${op.name} ${op.discriminator} ${variant}` : op.name
}

const hidden = (route: AgentOperation, place: Place, name: string): boolean =>
  (place.shelf === 'project' && name === PROJECT_ID) ||
  (route.shelfSelector !== undefined && route.shelfSelector.in !== 'fields' && (OLD_SHELF_FIELDS as readonly string[]).includes(name))

export function shownFieldsOf(route: AgentOperation, place: Place, input: OperationInput = {}): ReadonlyMap<string, FlatField> {
  return new Map([...flatFieldsOf(route, input).known].filter(([name]) => !hidden(route, place, name)))
}

function withoutOldShelf(flat: Flat, route: AgentOperation): Flat {
  const { scope: _scope, projectId: _projectId, ...rest } = flat
  if (route.shelfSelector?.in !== 'fields') return rest
  if (!isObject(flat.fields)) return flat
  const fields = withoutOldShelf(flat.fields, { ...route, shelfSelector: { ...route.shelfSelector, in: 'body' } })
  const { fields: _fields, ...others } = flat
  return Object.keys(fields).length > 0 ? { ...others, fields } : others
}

export function flatFieldsGiven(route: AgentOperation, place: Place, input: OperationInput): { shelf?: string; fields: Flat } | null {
  const flat = laidFlat(route, input)
  if (!flat) return null
  if (route.shelfSelector) {
    const shelf = oldShelfOf(input, route.shelfSelector.in)
    return shelf === undefined ? { fields: flat } : { shelf, fields: withoutOldShelf(flat, route) }
  }
  if (place.shelf === undefined) return { fields: flat }
  const { [PROJECT_ID]: project, ...fields } = flat
  if (place.shelf !== 'project') return { shelf: shelfArgumentOf(place.shelf), fields: flat }
  return project === undefined ? { fields } : { shelf: String(project), fields }
}

export function doorInputOf({ op, variant }: Place, given: { shelf?: string; fields: Flat }): Flat {
  return {
    ...(isMerged(op) && variant !== undefined ? { [(op as MergedOperation).discriminator]: variant } : {}),
    ...(given.shelf === undefined ? {} : { [SHELF_WORD]: given.shelf }),
    ...given.fields,
  }
}
