import { isRecord } from '@/lib/agent-api/json-record'
import { clip } from '@/lib/agent-api/print/cell'
import type { ConnectorTool } from './vocabulary'

type InputSchema = ConnectorTool['inputSchema']

function kindOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

const JSON_KINDS: readonly unknown[] = ['null', 'boolean', 'number', 'integer', 'string', 'array', 'object']

function fits(value: unknown, type: unknown): boolean {
  const kinds: readonly unknown[] = Array.isArray(type) ? type : [type]
  if (kinds.length === 0 || !kinds.every((kind) => JSON_KINDS.includes(kind))) return true
  const kind = kindOf(value)
  return kinds.includes(kind) || (kinds.includes('integer') && Number.isInteger(value))
}

const COMPOSED = ['$ref', 'allOf', 'anyOf', 'oneOf', 'if', 'patternProperties', 'dependentSchemas']

const takesOnly = (schema: Record<string, unknown>): boolean =>
  schema.additionalProperties === false && !COMPOSED.some((keyword) => keyword in schema)

/** What is wrong with a call before anybody is asked about it: names and kinds of the top level. The server checks the rest. */
export function misfitOf(tool: Pick<ConnectorTool, 'name' | 'inputSchema'>, given: Record<string, unknown>): string | null {
  const properties = isRecord(tool.inputSchema.properties) ? tool.inputSchema.properties : {}
  const known = Object.keys(properties)
  const required = Array.isArray(tool.inputSchema.required)
    ? tool.inputSchema.required.filter((name): name is string => typeof name === 'string')
    : []
  const filledIn = (name: string) => isRecord(properties[name]) && 'default' in properties[name]
  const missing = required.filter((name) => given[name] === undefined && !filledIn(name))
  const strange = takesOnly(tool.inputSchema) ? Object.keys(given).filter((name) => !known.includes(name)) : []
  const wrong = known.filter((name) => {
    const property = properties[name]
    if (given[name] === undefined || !isRecord(property)) return false
    return !(given[name] === null && property.nullable === true) && !fits(given[name], property.type)
  })
  const said = [
    missing.length > 0 ? `missing: ${missing.join(', ')}` : null,
    strange.length > 0 ? `unknown: ${strange.join(', ')} (it takes ${known.join(', ')})` : null,
    wrong.length > 0 ? `wrong kind of value: ${wrong.join(', ')}` : null,
  ].filter(Boolean)
  return said.length > 0 ? `${tool.name} was not called. ${said.join('; ')}.` : null
}

const SHORTENED = 'Shortened: the service’s own schema is too long to show, so long parts of its arguments are left out.'
const SHORT_PART_CHARS = 300

const sizeOf = (value: unknown): number => JSON.stringify(value)?.length ?? 0

function withoutLongParts(argument: unknown): unknown {
  if (!isRecord(argument)) return argument
  const parts = Object.entries(argument).filter(([, part]) => typeof part === 'string' || sizeOf(part) <= SHORT_PART_CHARS)
  return Object.fromEntries(parts.map(([name, part]) => [name, typeof part === 'string' ? clip(part, SHORT_PART_CHARS) : part]))
}

export function schemaWithin(schema: InputSchema, maxChars: number): InputSchema {
  if (sizeOf(schema) <= maxChars) return schema
  const { properties, required } = schema
  const unnamed = { type: 'object', description: SHORTENED }
  const shortened = {
    ...unnamed,
    ...(isRecord(properties) ? { properties: Object.fromEntries(Object.entries(properties).map(([name, argument]) => [name, withoutLongParts(argument)])) } : {}),
    ...(Array.isArray(required) ? { required } : {}),
  }
  return sizeOf(shortened) <= maxChars ? shortened : unnamed
}
