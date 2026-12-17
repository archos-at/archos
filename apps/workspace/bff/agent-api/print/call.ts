import type { AgentOperation } from '../operation'
import { shelfArgumentOf } from '../operation'
import { findMergedOperation, variantOfRoute } from '../catalog'
import type { OperationInput } from '../dispatch'
import { isRecord } from '../json-record'
import { SHELF_WORD } from '../shelf-word'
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
  const of = variantOfRoute(route)
  const merged = of && findMergedOperation(of.operation)
  const { params, ...rest } = input
  const sent = { ...(params && Object.keys(params).length > 0 ? { params } : {}), ...rest }
  if (!of || !merged) return { name: route, input: sent }
  const shelf = shelfArgumentOf(of.shelf)
  return { name: merged.name, input: { [merged.discriminator]: of.variant, ...(shelf ? { [SHELF_WORD]: shelf } : {}), ...sent } }
}

const takes = (schema: z.ZodType | undefined, key: string): boolean =>
  schema !== undefined && 'shape' in schema && isRecord(schema.shape) && key in schema.shape

function positionOf(body: unknown): Readonly<Record<string, unknown>> | null {
  if (!isRecord(body)) return null
  if (typeof body.nextCursor === 'string' && body.nextCursor !== '') return { cursor: body.nextCursor }
  return typeof body.nextOffset === 'number' ? { offset: body.nextOffset } : null
}

function movedOn(op: Printed, call: DoorCall, position: Readonly<Record<string, unknown>>): string | null {
  const slot = Object.keys(position).every((key) => takes(op.query, key)) ? 'query' : Object.keys(position).every((key) => takes(op.body, key)) ? 'body' : null
  if (!slot) return null
  const held = call.input[slot]
  const next = { ...call, input: { ...call.input, [slot]: { ...(isRecord(held) ? held : {}), ...position } } }
  const said = JSON.stringify(position)
  return fitsOnALine(next) ? `More: ${callText(next)}` : `More: the same call with ${said.slice(1, -1)} in input.${slot}`
}

export function moreCalls(op: Printed, call: DoorCall, body: unknown, positions: readonly Readonly<Record<string, unknown>>[] = []): string[] {
  const own = positionOf(body)
  return [...(own ? [own] : []), ...positions].map((position) => movedOn(op, call, position) ?? `More follow after ${JSON.stringify(position)}.`)
}
