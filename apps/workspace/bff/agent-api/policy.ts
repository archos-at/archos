import { BACKEND_OPERATIONS, type BackendOperation, findBackendOperation } from './backend-operations'
import {
  AGENT_OPERATIONS,
  DOOR_OPERATIONS,
  findDoorOperation,
  findMergedOperation,
  findOperation,
  isVariantRoute,
  renamedTo,
  variantOfRoute,
} from './catalog'
import { isRecord } from './json-record'
import { type AgentDoor, agentWritesOf, isOnDoor, isRouteOfferedOnDoor } from './exposure'
import {
  AGENT_DOMAINS,
  CODE_MODE_LINE,
  type AgentDomain,
  type AgentOperation,
  type DoorOperation,
  type MergedOperation,
  type Sensitivity,
  type VariantRoutes,
  annotationsOf,
  isCodeTier,
  isMerged,
  routesOf,
  shelfArgumentOf,
  variantRoutesOf,
} from './operation'
import type { AgentPrincipal } from './principal'
import { type KnownFeatureFlag, isFeatureEnabled } from '@/lib/authz/feature-flags'
import { WORKSPACE_PROVIDER } from '@/lib/brand'
import type { OperationInput } from './dispatch'
import { type CallRefusal, type RoutedCall, routeCall } from './variants'

export { SENSITIVE_SCOPE, SENSITIVE_SCOPE_ENFORCED_BY_WORKOS } from './sensitive-grant'

export type { AgentDoor, Credential } from './exposure'
export { doorOfPrincipal, isOnDoor, licensedTextFor } from './exposure'

export type CallDecision = 'run' | 'propose'

interface Gated {
  readonly name: string
  readonly sensitivity?: Sensitivity
  readonly feature?: KnownFeatureFlag
}

export function canSee(principal: AgentPrincipal, op: Gated | MergedOperation): boolean {
  if ('variants' in op) return variantRoutesOf(op).some((route) => canSee(principal, route))
  return offeredWithoutFeature(principal, op) && holdsFeature(principal, op)
}

function offeredWithoutFeature(principal: AgentPrincipal, op: Gated): boolean {
  if (!isRouteOfferedOnDoor(principal, op.name)) return false
  return !op.sensitivity || maySeeSensitive(principal, op.sensitivity)
}

function holdsFeature(principal: AgentPrincipal, op: Gated): boolean {
  return !op.feature || isFeatureEnabled(principal.session, op.feature)
}

export function withheldFeature(principal: AgentPrincipal, name: string): KnownFeatureFlag | undefined {
  const op = findOperation(name) ?? findBackendOperation(name)
  if (!op?.feature || !offeredWithoutFeature(principal, op) || holdsFeature(principal, op)) return undefined
  return op.feature
}

export function maySeeSensitive(principal: AgentPrincipal, sensitivity: Sensitivity): boolean {
  return (principal.sensitiveGrant ?? []).includes(sensitivity)
}

export function visibleDomains(door: AgentDoor = 'office'): readonly AgentDomain[] {
  const onDoor = new Set<AgentDomain>([
    ...AGENT_OPERATIONS.filter((op) => isOnDoor(op.name, door)).map((op) => op.domain),
    ...BACKEND_OPERATIONS.filter((op) => isOnDoor(op.name, door)).map((op) => op.domain),
  ])
  return AGENT_DOMAINS.filter((domain) => onDoor.has(domain))
}

export function visibleOperations(principal: AgentPrincipal): readonly DoorOperation[] {
  return DOOR_OPERATIONS.filter((op) => canSee(principal, op))
}

export function findVisibleOperation(principal: AgentPrincipal, name: string): DoorOperation | undefined {
  const op = findDoorOperation(name)
  return op && canSee(principal, op) ? op : undefined
}

export function isRetiredName(name: string): boolean {
  const current = renamedTo(name) ?? name
  return isVariantRoute(current) && !findMergedOperation(current)
}

export function findCallableOperation(principal: AgentPrincipal, name: string): DoorOperation | undefined {
  return isRetiredName(name) ? undefined : findVisibleOperation(principal, name)
}

export function retiredNameRefusal(principal: AgentPrincipal, name: string): string | undefined {
  const of = isRetiredName(name) ? variantOfRoute(renamedTo(name) ?? name) : undefined
  const op = of && findMergedOperation(of.operation)
  if (!of || !op || !visibleVariants(principal, op).includes(of.variant)) return undefined
  const argument = shelfArgumentOf(of.shelf)
  const shelf = argument ? ` and \`shelf: ${argument}\`` : ''
  const code = isCodeTier(op.variants[of.variant] as VariantRoutes) ? ` ${CODE_MODE_LINE}` : ''
  return `"${name}" is now \`${op.name}\` with \`${op.discriminator}: ${of.variant}\`${shelf}. Call that.${code}`
}

export function findVisibleRouteOperation(principal: AgentPrincipal, name: string): AgentOperation | undefined {
  const op = findOperation(name)
  return op && canSee(principal, op) ? op : undefined
}

export function visibleVariants(principal: AgentPrincipal, op: MergedOperation): string[] {
  return Object.entries(op.variants)
    .filter(([, routes]) => routesOf(routes).some((route) => canSee(principal, route)))
    .map(([value]) => value)
}

export function withheldValueFeature(principal: AgentPrincipal, op: MergedOperation, value: unknown): KnownFeatureFlag | undefined {
  if (typeof value !== 'string' || !Object.hasOwn(op.variants, value)) return undefined
  const routes = routesOf(op.variants[value] as VariantRoutes)
  if (routes.some((route) => canSee(principal, route))) return undefined
  return routes.map((route) => withheldFeature(principal, route.name)).find((feature) => feature !== undefined)
}

export function featureValueRefusal(principal: AgentPrincipal, op: MergedOperation, value: string, feature: KnownFeatureFlag): string {
  const runs = visibleVariants(principal, op)
  return (
    `${op.name} with ${op.discriminator} ${value} needs the ${feature} feature, which is not switched on for this ` +
    `organization. Only ${WORKSPACE_PROVIDER} switches it on per organization (feature flag \`${feature}\`); tell the ` +
    `person it is off for their office. Here ${op.name} runs ${op.discriminator}: ${runs.join(', ')}.`
  )
}

export interface RouteRefusal extends CallRefusal {
  readonly code: 'VALIDATION_ERROR' | 'UNKNOWN_OPERATION'
  readonly feature?: KnownFeatureFlag
}

function nounAndVerb(name: string): { noun: string; verb: string } {
  const at = name.lastIndexOf('-')
  return { noun: name.slice(0, at), verb: name.slice(at + 1) }
}

type Effect = 'read' | 'change' | 'delete'

function effectOf(principal: AgentPrincipal, op: DoorOperation, variant?: string): Effect {
  const routes = isMerged(op) ? (variant ? [variant] : visibleVariants(principal, op)).flatMap((shown) => routesOf(op.variants[shown])) : [op]
  const annotations = routes.map((route) => annotationsOf(route))
  if (annotations.some((each) => each.destructiveHint)) return 'delete'
  return annotations.every((each) => each.readOnlyHint) ? 'read' : 'change'
}

/** Which operation of the same noun does what a refused value asked this one for, read from the names in the catalogue. */
function doneElsewhere(principal: AgentPrincipal, op: MergedOperation, input: OperationInput): string {
  const value = (input as Readonly<Record<string, unknown>>)[op.discriminator]
  const { noun, verb } = nounAndVerb(op.name)
  if (value === verb) return ''
  const asked: Effect = effectOf(principal, op) === 'read' ? 'read' : 'change'
  const siblings = visibleOperations(principal).filter((other) => other.name !== op.name && nounAndVerb(other.name).noun === noun)
  if (typeof value === 'string') {
    const named = siblings.find((other) => other.name === `${noun}-${value}` && effectOf(principal, other) === asked)
    if (named) return ` ${named.name} does that.`
    for (const other of siblings) {
      if (isMerged(other) && visibleVariants(principal, other).includes(value) && effectOf(principal, other, value) === asked) return ` ${other.name} ${other.discriminator} ${value} does that.`
    }
  }
  const list = siblings.find((other) => other.name === `${noun}-list`)
  return list && verb === 'find' ? ` To list them, call ${list.name}.` : ''
}

export function visibleRoute(
  principal: AgentPrincipal,
  op: DoorOperation,
  input: OperationInput,
): RoutedCall | RouteRefusal {
  const shown = isMerged(op) ? new Set(visibleVariants(principal, op)) : undefined
  if (isMerged(op)) {
    const value = (input as Readonly<Record<string, unknown>>)[op.discriminator]
    const feature = withheldValueFeature(principal, op, value)
    if (feature) return { refusal: featureValueRefusal(principal, op, value as string, feature), about: 'value', code: 'UNKNOWN_OPERATION', feature }
  }
  const routed = routeCall(op, input, shown && ((value) => shown.has(value)))
  if ('refusal' in routed) {
    const named = routed.about === 'value' && isMerged(op) ? { refusal: `${routed.refusal}${doneElsewhere(principal, op, input)}` } : {}
    return { ...routed, ...named, code: routed.unknownValue ? 'UNKNOWN_OPERATION' : 'VALIDATION_ERROR' }
  }
  if (!isMerged(op) || canSee(principal, routed.op)) return routed
  return {
    refusal: `${op.name} has no ${op.discriminator} "${routed.variant}" here. search-operations finds the right name`,
    about: 'value',
    code: 'UNKNOWN_OPERATION',
  }
}

export function visibleBackendOperations(principal: AgentPrincipal): readonly BackendOperation[] {
  return BACKEND_OPERATIONS.filter((op) => canSee(principal, op))
}

// Old names, with `RENAMED_OPERATIONS` in `catalog/index.ts`: drop after release 2026-W53.
export const RENAMED_BACKEND_OPERATIONS: Readonly<Record<string, string>> = {
  'knowledge-image-view': 'document-look',
  'files-list': 'files-browse',
}

function filesListInput(given: Record<string, unknown>): Record<string, unknown> {
  const { folder, revisions_of: revisionsOf, view, ...rest } = given
  const named = typeof folder === 'string' && folder.trim() !== '' ? folder.trim().replace(/\/+$/, '') : undefined
  if (typeof revisionsOf === 'string' && revisionsOf.trim() !== '') {
    return { ...rest, how: 'revisions', path: named ? `${named}/${revisionsOf.trim()}` : revisionsOf.trim() }
  }
  const at = named ? { path: named } : {}
  return view === 'tree' ? { ...rest, how: 'tree', ...at } : { offset: 0, ...rest, how: 'list', ...at }
}

const RENAMED_BACKEND_INPUTS: Readonly<Record<string, (given: Record<string, unknown>) => Record<string, unknown>>> = {
  'files-list': filesListInput,
}

const INPUT_PARTS = ['params', 'query', 'body'] as const

function laidFlat(given: Record<string, unknown>): Record<string, unknown> {
  const parts = INPUT_PARTS.filter((part) => isRecord(given[part]))
  const beside = Object.entries(given).filter(([key]) => !parts.some((part) => part === key))
  return Object.assign({}, ...parts.map((part) => given[part]), Object.fromEntries(beside))
}

export function backendInputOf(name: string, given: Record<string, unknown>): Record<string, unknown> {
  const input = laidFlat(given)
  return Object.hasOwn(RENAMED_BACKEND_INPUTS, name) ? RENAMED_BACKEND_INPUTS[name](input) : input
}

export function findVisibleBackendOperation(principal: AgentPrincipal, name: string): BackendOperation | undefined {
  const op = findBackendOperation(name) ?? findBackendOperation(RENAMED_BACKEND_OPERATIONS[name] ?? '')
  return op && canSee(principal, op) ? op : undefined
}

export function callDecision(principal: AgentPrincipal, op: AgentOperation): CallDecision {
  if (principal.credential === 'person') return 'run'
  if (annotationsOf(op).readOnlyHint) return 'run'
  return agentWritesOf(op.name) === 'direct' ? 'run' : 'propose'
}
