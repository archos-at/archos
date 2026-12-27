import { z } from 'zod'
import type { BackendOperation } from './backend-operations'
import { corrected } from './call-repair'
import { checkedInput } from './dispatch'
import { readAsMeant } from './first-guess'
import type { Flat } from './flat-call'
import { type Fault, faultsOf } from './input-faults'
import { isRecord } from './json-record'
import { reasonsOf } from './input-reasons'
import { notRun, sendLine } from './input-refusal'
import type { AgentOperation } from './operation'
import type { AgentPrincipal } from './principal'

type Node = Record<string, unknown>

function strict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strict)
  if (!isRecord(node)) return node
  const inner = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, strict(value)]))
  return isRecord(node.properties) && node.additionalProperties === undefined ? { ...inner, additionalProperties: false } : inner
}

const bodies = new Map<string, z.ZodType>()

function bodyOf(op: BackendOperation, projectKnown: boolean): z.ZodType {
  const key = `${op.name}#${projectKnown}`
  const held = bodies.get(key)
  if (held) return held
  const schema = strict(op.inputSchema) as Node
  const required = (op.inputSchema.required ?? []).filter((name) => !projectKnown || name !== 'projectId')
  const body = z.fromJSONSchema({ ...schema, required } as Parameters<typeof z.fromJSONSchema>[0])
  bodies.set(key, body)
  return body
}

function routeLike(principal: AgentPrincipal, op: BackendOperation): AgentOperation {
  const projectKnown = principal.credential === 'turn'
  return { ...op, sensitivity: undefined, method: 'POST', readOnly: op.annotations.readOnlyHint, path: '/api/agent', load: async () => ({}), body: bodyOf(op, projectKnown) }
}

export function backendReadAsMeant(principal: AgentPrincipal, op: BackendOperation, given: Flat): { sent: Flat; repaired: boolean } {
  const route = routeLike(principal, op)
  const meant = readAsMeant(route, given)
  const { body } = checkedInput(route, { body: meant })
  return { sent: body as Flat, repaired: meant !== given }
}

export function backendCall(principal: AgentPrincipal, op: BackendOperation, given: Flat): string | null {
  const { input } = corrected(routeLike(principal, op), given)
  return input && sendLine(op.name, input)
}

const isMissingProject = (fault: Fault): boolean => fault.kind === 'missing' && fault.path.length === 1 && fault.path[0] === 'projectId'

export function backendInputRefusal(principal: AgentPrincipal, op: BackendOperation, given: Flat, refusedByBackend = false): { text: string; faults: readonly Fault[] } | null {
  const route = routeLike(principal, op)
  const { idempotencyKey: _key, ...body } = given
  const faults = faultsOf(route, { body })
  const decisive = faults.filter((fault) => (refusedByBackend ? true : fault.kind !== 'wrong') && !isMissingProject(fault))
  if (decisive.length === 0) return null
  const { input, advice } = corrected(route, given)
  return { text: notRun(reasonsOf({ op: route }, route, { body }, faults, advice), input && sendLine(op.name, input)), faults }
}
