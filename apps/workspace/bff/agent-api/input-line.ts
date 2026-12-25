import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'

const OPTIONAL_SHOWN = 6
const CHOICES_SHOWN = 8
const SAID_ONCE_FOR_ALL: ReadonlySet<string> = new Set(['idempotencyKey', 'ifMatch'])

export function choiceLine(field: string, values: readonly string[]): string {
  return `${field}: ${values.slice(0, CHOICES_SHOWN).join(' | ')}${values.length > CHOICES_SHOWN ? ' | …' : ''}`
}

export function inputLine(schema: JsonSchemaNode): string {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchemaNode>
  const required = (schema.required as string[] | undefined) ?? []
  const fixed = Object.keys(properties).filter((name) => typeof properties[name]?.const === 'string')
  const wanted = required.filter((name) => !fixed.includes(name) && !SAID_ONCE_FOR_ALL.has(name))
  const optional = Object.keys(properties).filter((name) => !fixed.includes(name) && !required.includes(name) && !SAID_ONCE_FOR_ALL.has(name))
  const more = optional.length > OPTIONAL_SHOWN ? ' …' : ''
  const needed = [...fixed.map((name) => `${name}: ${String(properties[name]?.const)}`), ...wanted].join(', ')
  const allowed = optional.length > 0 ? `[${optional.slice(0, OPTIONAL_SHOWN).join(', ')}${more}]` : ''
  return [needed, allowed].filter(Boolean).join(' ') || 'no input'
}
