import 'server-only'

import { AGENT_OPERATIONS } from './catalog'
import { type OperationInput, callOperation } from './dispatch'
import { isRecord } from './json-record'
import type { AgentOperation } from './operation'
import { ownShelfReadable } from './own-shelf'
import { callDecision, canSee } from './policy'
import { recordHolding } from './print'
import { readGateFor } from './read-gate'
import type { McpCallContext } from './telemetry'

type Values = Readonly<Record<string, unknown>>

interface Reading {
  readonly op: AgentOperation
  readonly row?: { readonly param: string; readonly id: string }
}

const LAST_SEGMENT = /\/([^/]+)$/
const OWN_SEGMENT = /^\[(\w+)\]$/

const readsByPath = new Map(AGENT_OPERATIONS.filter((op) => op.method === 'GET' && !op.binaryResponse && !op.tier).map((op) => [op.path as string, op]))

function readingOf(op: AgentOperation, input: OperationInput): Reading | null {
  if (op.method !== 'PATCH' && op.method !== 'PUT') return null
  const own = readsByPath.get(op.path)
  if (own) return { op: own }
  const above = readsByPath.get(op.path.replace(LAST_SEGMENT, ''))
  if (!above) return null
  const param = OWN_SEGMENT.exec(LAST_SEGMENT.exec(op.path)?.[1] ?? '')?.[1]
  if (param === undefined) return { op: above }
  const id = input.params?.[param]
  return id === undefined ? null : { op: above, row: { param, id } }
}

const recordsOf = (body: unknown): Values[] => {
  const lists = Array.isArray(body) ? [body] : isRecord(body) ? Object.values(body).filter(Array.isArray) : []
  return lists.flat().filter(isRecord)
}

function valuesIn(body: unknown, { row }: Reading, sent: unknown): Values | undefined {
  if (row) return recordsOf(body).find((each) => each.id === row.id || each[row.param] === row.id)
  return isRecord(body) && isRecord(sent) ? recordHolding(body, Object.keys(sent)) : undefined
}

export async function valuesBefore(ctx: McpCallContext, op: AgentOperation, input: OperationInput): Promise<Values | undefined> {
  const reading = ctx.codeRun ? null : readingOf(op, input)
  if (!reading || !canSee(ctx.principal, reading.op) || callDecision(ctx.principal, reading.op) !== 'run') return undefined
  const params = Object.fromEntries(Object.keys(reading.op.params?.shape ?? {}).flatMap((key) => (input.params?.[key] === undefined ? [] : [[key, input.params[key]]])))
  const asked: OperationInput = Object.keys(params).length > 0 ? { params } : {}
  try {
    if (await readGateFor(ctx.principal).beforeRead(reading.op, asked)) return undefined
    const result = await callOperation(reading.op, asked, ctx.principal.session, 'agent', { ownShelfReadable: ownShelfReadable(ctx) })
    if (!result.ok || (await readGateFor(ctx.principal).afterRead(reading.op, asked))) return undefined
    return valuesIn(result.body, reading, input.body)
  } catch {
    return undefined
  }
}
