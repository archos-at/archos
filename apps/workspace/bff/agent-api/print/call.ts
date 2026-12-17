import type { AgentOperation } from '../operation'
import { findOperation } from '../catalog'
import type { OperationInput } from '../dispatch'
import { doorInputOf, flatFieldsGiven } from '../flat-call'
import { isRecord } from '../json-record'
import { placeOfRoute } from '../place-of-route'
import type { z } from 'zod'

export const ANSWER_PAGE = 'answerPage'

const MAX_CALL_CHARS = 2_000
const HIDDEN = /[\p{Cf}\p{Zl}\p{Zp}\u0085]/gu

export type Printed = Pick<AgentOperation, 'name' | 'query' | 'body'>

export interface DoorCall {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

export function callText(call: DoorCall): string {
  const json = JSON.stringify({ name: call.name, input: call.input })
  return `call-operation ${json.replace(HIDDEN, (char) => `\\u${(char.codePointAt(0) as number).toString(16).padStart(4, '0')}`)}`
}

export const fitsOnALine = (call: DoorCall): boolean => callText(call).length <= MAX_CALL_CHARS

export function pageCall(call: DoorCall, page: number): string {
  const next = { ...call, input: { ...call.input, [ANSWER_PAGE]: page } }
  return fitsOnALine(next) ? callText(next) : `the same call with "${ANSWER_PAGE}": ${page} at the top of input`
}

export function callOfRoute(route: string, input: OperationInput): DoorCall {
  const op = findOperation(route)
  if (!op) return { name: route, input: { ...input } }
  const place = placeOfRoute(op)
  const flat = flatFieldsGiven(op, place, input)
  if (flat) return { name: place.op.name, input: doorInputOf(place, flat) }
  return { name: place.op.name, input: { ...doorInputOf(place, { fields: {} }), ...input } }
}

const takes = (schema: z.ZodType | undefined, key: string): boolean =>
  schema !== undefined && 'shape' in schema && isRecord(schema.shape) && key in schema.shape

function positionOf(body: unknown): Readonly<Record<string, unknown>> | null {
  if (!isRecord(body)) return null
  if (typeof body.nextCursor === 'string' && body.nextCursor !== '') return { cursor: body.nextCursor }
  return typeof body.nextOffset === 'number' ? { offset: body.nextOffset } : null
}

function movedOn(op: Printed, call: DoorCall, position: Readonly<Record<string, unknown>>): string | null {
  if (!Object.keys(position).every((key) => takes(op.query, key) || takes(op.body, key))) return null
  const next = { ...call, input: { ...call.input, ...position } }
  const said = JSON.stringify(position)
  return fitsOnALine(next) ? `More: ${callText(next)}` : `More: the same call with ${said.slice(1, -1)} at the top of input`
}

export function moreCalls(op: Printed, call: DoorCall, body: unknown, positions: readonly Readonly<Record<string, unknown>>[] = []): string[] {
  const own = positionOf(body)
  return [...(own ? [own] : []), ...positions].map((position) => movedOn(op, call, position) ?? `More follow after ${JSON.stringify(position)}.`)
}
