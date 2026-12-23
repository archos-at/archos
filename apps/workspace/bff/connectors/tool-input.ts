import type { ConnectorTool } from './vocabulary'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function kindOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function fits(value: unknown, type: unknown): boolean {
  const kinds = (Array.isArray(type) ? type : [type]).filter((kind): kind is string => typeof kind === 'string')
  if (kinds.length === 0) return true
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
  const missing = required.filter((name) => given[name] === undefined)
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
