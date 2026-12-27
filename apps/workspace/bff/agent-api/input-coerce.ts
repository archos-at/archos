import type { z } from 'zod'
import { type JsonSchemaNode, toJsonSchema } from '@/lib/api/zod-json-schema'
import { type Schema, accepts, coreOf, elementOf, fieldsOf } from './input-fields'
import { isRecord } from './json-record'
import { foldedName, nearName } from './near-name'

const MIN_PREFIX = 4

export function choicesOf(schema: Schema): readonly string[] {
  const def = coreOf(schema)._zod.def
  if (def.type === 'enum') return Object.values((def as z.core.$ZodEnumDef).entries).filter((value) => typeof value === 'string')
  if (def.type === 'literal') return (def as z.core.$ZodLiteralDef<z.core.util.Literal>).values.filter((value) => typeof value === 'string')
  if (def.type === 'union') return (def as z.core.$ZodUnionDef).options.flatMap(choicesOf)
  return []
}

const SAME_WORD: readonly (readonly string[])[] = [
  ['list', 'ls'],
  ['quarantine', 'held'],
]

export function nearChoice(given: string, choices: readonly string[]): string | undefined {
  const near = nearName(given, choices)
  if (near !== undefined) return near
  const folded = foldedName(given)
  const meant = choices.filter((choice) => SAME_WORD.some((words) => words.includes(folded) && words.includes(choice)))
  if (meant.length === 1) return meant[0]
  if (folded.length < MIN_PREFIX) return undefined
  const same = choices.filter((choice) => foldedName(choice).startsWith(folded) || folded.startsWith(foldedName(choice)))
  return same.length === 1 ? same[0] : undefined
}

export function parsedJson(value: string): unknown {
  if (!/^\s*[[{]/.test(value)) return undefined
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}

function fromText(schema: Schema, value: string): unknown[] {
  const trimmed = value.trim()
  const number = /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : undefined
  const flag = trimmed.toLowerCase() === 'true' ? true : trimmed.toLowerCase() === 'false' ? false : undefined
  return [trimmed, number, flag, parsedJson(trimmed), nearChoice(trimmed, choicesOf(schema))]
}

function asOnlyField(schema: Schema, value: unknown): unknown {
  const fields = fieldsOf(schema)
  if (!fields) return undefined
  const required = [...fields.known].filter(([, field]) => field.required)
  return required.length === 1 ? { [(required[0] as [string, unknown])[0]]: value } : undefined
}

function fromObject(value: Record<string, unknown>): unknown {
  const held = Object.values(value)
  return held.length === 1 ? held[0] : undefined
}

function largest(schema: Schema, value: number): number | undefined {
  try {
    const node = toJsonSchema(schema as Parameters<typeof toJsonSchema>[0]) as JsonSchemaNode
    return typeof node.maximum === 'number' && value > node.maximum ? node.maximum : undefined
  } catch {
    return undefined
  }
}

function candidatesFor(schema: Schema, value: unknown): unknown[] {
  const element = elementOf(schema)
  const single = element && !Array.isArray(value) ? coerced(element, value) : undefined
  const kinds =
    typeof value === 'string'
      ? fromText(schema, value)
      : typeof value === 'number'
        ? [String(value), largest(schema, value)]
        : typeof value === 'boolean'
          ? [String(value)]
          : Array.isArray(value)
            ? value.length === 1
              ? [value[0]]
              : []
            : isRecord(value)
              ? [fromObject(value)]
              : []
  return [...kinds, ...(single === undefined ? [] : [[single]]), ...(isRecord(value) ? [] : [asOnlyField(schema, value)])]
}

const isScalar = (value: unknown): value is boolean | number => typeof value === 'boolean' || typeof value === 'number'

/** A query string carries text, so a boolean or a number the field only takes written out is written out. */
export function asQueryText(schema: Schema, query: unknown): unknown {
  const fields = isRecord(query) ? fieldsOf(schema, query) : null
  if (!isRecord(query) || !fields) return query
  const written = (field: Schema, value: unknown): unknown => {
    const element = elementOf(field)
    if (element && Array.isArray(value)) return value.map((item) => written(element, item))
    return isScalar(value) && !accepts(field, value) && accepts(field, String(value)) ? String(value) : value
  }
  return Object.fromEntries(
    Object.entries(query).map(([key, value]) => {
      const candidates = fields.known.get(key)?.schemas.map((field) => written(field, value)) ?? []
      return [key, candidates.find((candidate) => candidate !== value) ?? value]
    }),
  )
}

/** The same in a JSON body, only where the field is a closed set of words and the value names one of them. */
export function asChoice(schema: Schema, value: unknown): unknown {
  if (isScalar(value)) return !accepts(schema, value) && choicesOf(schema).includes(String(value)) ? String(value) : value
  const element = elementOf(schema)
  if (element && Array.isArray(value)) return value.map((item) => asChoice(element, item))
  const fields = isRecord(value) ? fieldsOf(schema, value) : null
  if (!isRecord(value) || !fields) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => {
      const candidates = fields.known.get(key)?.schemas.map((field) => asChoice(field, held)) ?? []
      return [key, candidates.find((candidate) => candidate !== held) ?? held]
    }),
  )
}

export function coerced(schema: Schema, value: unknown): unknown {
  if (accepts(schema, value)) return value
  return candidatesFor(schema, value).find((candidate) => candidate !== undefined && accepts(schema, candidate))
}
