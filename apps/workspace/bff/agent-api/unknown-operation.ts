import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { featureDisabledProblem } from '@/lib/authz/feature-disabled'
import { corrected } from './call-repair'
import { backendCall } from './backend-input'
import { findOperation, renamedTo } from './catalog'
import { MAX_SEARCH_QUERY_LENGTH, rank } from './discovery-search'
import { checkedInput } from './dispatch'
import type { MetaToolName } from './discovery-meta-tools'
import { problemFailure, refusalResult } from './door-problem'
import { NOT_FOUND } from './first-words'
import { type Flat, doorInputOf, flatFieldsGiven } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { placeFields } from './flat-input'
import { notRun, sendLine } from './input-refusal'
import { isRecord } from './json-record'
import { nearName } from './near-name'
import { type DoorOperation, isMerged } from './operation'
import {
  findCallableOperation,
  findVisibleBackendOperation,
  retiredNameRefusal,
  visibleBackendOperations,
  visibleOperations,
  visibleVariants,
  withheldFeature,
} from './policy'
import type { AgentPrincipal } from './principal'
import { SHELF_WORD } from './shelf-word'
import type { McpCallContext } from './telemetry'
import type { ShownValue } from './variants'

const refused = (text: string): CallToolResult => problemFailure(text, 404, 'UNKNOWN_OPERATION')

export function shownTo(principal: AgentPrincipal, op: DoorOperation): ShownValue | undefined {
  if (!isMerged(op)) return undefined
  const shown = new Set(visibleVariants(principal, op))
  return (value) => shown.has(value)
}

function callUnderNewName(ctx: McpCallContext, name: string, given: Flat): string | null {
  const route = findOperation(renamedTo(name) ?? name)
  if (!route) return null
  const { [SHELF_WORD]: shelf, ...fields } = given
  const placed = placeFields(route, fields)
  if ('twice' in placed) return null
  const place = placeOfRoute(route)
  const flat = flatFieldsGiven(route, place, checkedInput(route, placed.input))
  if (!flat) return null
  const input = doorInputOf(place, { ...(shelf === undefined ? {} : { shelf: String(shelf) }), ...flat })
  const { input: call } = corrected(place.op, input, shownTo(ctx.principal, place.op))
  return call && sendLine(place.op.name, call)
}

export function correctedCall(ctx: McpCallContext, near: string, given: Flat): string | null {
  const op = findCallableOperation(ctx.principal, near)
  if (op) {
    const { input } = corrected(op, given, shownTo(ctx.principal, op))
    return input && sendLine(op.name, input)
  }
  const backend = findVisibleBackendOperation(ctx.principal, near)
  return backend ? backendCall(ctx.principal, backend, given) : null
}

const CALL_TOOL: MetaToolName = 'call-operation'

function callInsideACall({ name, input }: Flat): string {
  const call = typeof name === 'string' ? sendLine(name, isRecord(input) ? input : {}) : null
  return notRun(`${CALL_TOOL} was called inside itself; give it the name and the input of the operation to run`, call)
}

export function unknownOperation(ctx: McpCallContext, name: string, given: Flat = {}): CallToolResult {
  const { principal } = ctx
  if (name === CALL_TOOL) return refused(callInsideACall(given))
  const retired = retiredNameRefusal(principal, name)
  if (retired) return refused(notRun(retired, callUnderNewName(ctx, name, given)))
  const feature = withheldFeature(principal, name)
  if (feature) return refusalResult({ status: 403, ok: false, body: featureDisabledProblem(feature) })
  const names = [...visibleOperations(principal), ...visibleBackendOperations(principal)].map((op) => op.name)
  const near = nearName(name, names)
  if (near !== undefined) return refused(notRun(`no operation is called "${name}"; it is ${near}`, correctedCall(ctx, near, given)))
  const closest = rank(ctx, name.slice(0, MAX_SEARCH_QUERY_LENGTH), undefined).slice(0, 5).map((hit) => hit.name)
  const hint = closest.length > 0 ? ` Closest: ${closest.join(', ')}.` : ''
  return refused(`${NOT_FOUND} no operation is called "${name}".${hint} search-operations finds the right name.`)
}
