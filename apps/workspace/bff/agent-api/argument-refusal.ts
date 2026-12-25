import 'server-only'

import { type StandardSchemaWithJSON, fromJsonSchema } from '@modelcontextprotocol/server'
import type { Fault } from './input-faults'
import { isRecord } from './json-record'
import { findCallableOperation, findVisibleBackendOperation } from './policy'
import { type Why, fieldNames, whyFaults } from './refusal-reason'
import { type McpCallContext, recordOperationCalled } from './telemetry'

type JsonSchema = Parameters<typeof fromJsonSchema>[0] & {
  readonly properties?: Record<string, object>
  readonly required?: readonly string[]
  readonly additionalProperties?: unknown
  readonly $defs?: object
}

export interface RefusedCall {
  readonly operation: string | null
  readonly domain: string | null
  readonly variant?: null
  readonly why: Why
}

async function isWrong(schema: JsonSchema, property: object, value: unknown): Promise<boolean> {
  const alone = fromJsonSchema({ ...property, ...(schema.$defs ? { $defs: schema.$defs } : {}) } as Parameters<typeof fromJsonSchema>[0])
  return Boolean((await alone['~standard'].validate(value)).issues)
}

/** What is wrong with arguments a tool's schema turned away: the fields by name, never what stood in them. */
async function whyArguments(schema: JsonSchema, args: unknown): Promise<Why> {
  if (!isRecord(args)) return { reason: 'input_not_object', fields: fieldNames([['input']]) }
  const properties = schema.properties ?? {}
  const faults: { kind: Fault['kind']; path: string[] }[] = (schema.required ?? []).flatMap((name) => (args[name] === undefined ? [{ kind: 'missing', path: [name] }] : []))
  for (const [name, value] of Object.entries(args)) {
    const property = Object.hasOwn(properties, name) ? properties[name] : undefined
    if (!property) {
      if (schema.additionalProperties === false) faults.push({ kind: 'unknown', path: [name] })
    } else if (await isWrong(schema, property, value)) faults.push({ kind: 'wrong', path: [name] })
  }
  return whyFaults(faults)
}

export type Refusing = (args: unknown, why: Why) => RefusedCall

export const refusedTool =
  (operation: string, domain: string | null = null): Refusing =>
  (_args, why) => ({ operation, domain, why })

/** `call-operation` is recorded as the operation it named, in the words `callOperationTool` has for the same faults. */
export const refusedCall =
  (ctx: McpCallContext): Refusing =>
  (args, why) => {
    const { name, input } = isRecord(args) ? args : {}
    const found = typeof name === 'string' ? (findCallableOperation(ctx.principal, name) ?? findVisibleBackendOperation(ctx.principal, name)) : null
    const named = { operation: found?.name ?? null, domain: found?.domain ?? null, variant: null }
    if (typeof name !== 'string' || name === '') return { ...named, why: { reason: 'bad_call', fields: fieldNames([['name']]) } }
    if (input !== undefined && !isRecord(input)) return { ...named, why: { reason: 'input_not_object', fields: fieldNames([['input']]) } }
    return { ...named, why }
  }

/** The SDK answers arguments its schema refuses before any handler runs, so this is the one place they are seen. */
export function recordingRefusals(ctx: McpCallContext, schema: object, refusing: Refusing): StandardSchemaWithJSON {
  const json = schema as JsonSchema
  const standard = fromJsonSchema(json)['~standard']
  return {
    '~standard': {
      ...standard,
      validate: async (args: unknown) => {
        const startedAt = Date.now()
        const result = await standard.validate(args)
        if (result.issues) {
          recordOperationCalled(ctx, { ...refusing(args, await whyArguments(json, args)), decision: 'refused', status: 400, problemCode: 'VALIDATION_ERROR', startedAt })
        }
        return result
      },
    },
  }
}
