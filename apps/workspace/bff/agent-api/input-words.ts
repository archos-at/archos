import { type JsonSchemaNode, toJsonSchema } from '@/lib/api/zod-json-schema'
import { fieldDescription } from './field-description'
import type { Path } from './input-faults'
import type { Schema } from './input-fields'

const MAX_DESCRIPTION = 240
const MAX_CHOICES = 24
const MAX_PATTERN = 100

export function pathWords(path: Path): string {
  return path.map((step, index) => (typeof step === 'number' ? `[${step}]` : index === 0 ? step : `.${step}`)).join('')
}

export function flatWords(text: string): string {
  return text.replace(/`(?:params|query|body)\.(?=\w)/g, '`')
}

interface WrittenForm {
  readonly words: string
  readonly fits: string
  readonly misfits: readonly string[]
}

const FORMAT_WORDS: Readonly<Record<string, string>> = {
  uuid: 'an id (a UUID)',
  date: 'a date (YYYY-MM-DD)',
  'date-time': 'a time (ISO 8601)',
  uri: 'a URL',
  email: 'an e-mail address',
}

const WRITTEN_FORMS: readonly WrittenForm[] = [
  { words: 'a date (YYYY-MM-DD)', fits: '2026-12-17', misfits: ['2026-12', '20261217', '2026-12-17T08:00:00Z', 'text'] },
  { words: 'a month (YYYY-MM)', fits: '2026-12', misfits: ['2026', '2026-12-17', 'text'] },
]

function writtenForm(pattern: string): string | undefined {
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- a pattern of our own schemas, at most 100 characters, tried only on the short fixed texts above
  const form = new RegExp(pattern)
  const accepts = (text: string): boolean => form.test(text)
  return WRITTEN_FORMS.find(({ fits, misfits }) => accepts(fits) && !misfits.some(accepts))?.words
}

function textWords(node: JsonSchemaNode): string {
  const format = typeof node.format === 'string' ? FORMAT_WORDS[node.format] : undefined
  if (format) return format
  const pattern = typeof node.pattern === 'string' && node.pattern.length <= MAX_PATTERN ? node.pattern : undefined
  const written = pattern && writtenForm(pattern)
  if (written) return written
  const text = typeof node.maxLength === 'number' ? `text up to ${node.maxLength} characters` : 'text'
  return pattern ? `${text} matching ${pattern}` : text
}

function numberWords(node: JsonSchemaNode, noun: string): string {
  const low = typeof node.minimum === 'number' && node.minimum > Number.MIN_SAFE_INTEGER ? node.minimum : undefined
  const high = typeof node.maximum === 'number' && node.maximum < Number.MAX_SAFE_INTEGER ? node.maximum : undefined
  if (low !== undefined && high !== undefined) return `${noun} from ${low} to ${high}`
  if (low !== undefined) return `${noun} from ${low}`
  return high === undefined ? noun : `${noun} up to ${high}`
}

function objectWords(node: JsonSchemaNode): string {
  const properties = Object.entries((node.properties ?? {}) as Record<string, JsonSchemaNode>)
  if (properties.length === 0) return 'an object'
  const required = new Set((node.required as string[] | undefined) ?? [])
  const fields = properties.map(([name]) => `${name}${required.has(name) ? '*' : ''}`)
  return `an object { ${fields.slice(0, MAX_CHOICES).join(', ')}${fields.length > MAX_CHOICES ? ', …' : ''} }`
}

function choiceWords(values: readonly unknown[]): string {
  const shown = values.slice(0, MAX_CHOICES).map(String).join(', ')
  return `one of ${shown}${values.length > MAX_CHOICES ? ', …' : ''}`
}

function nodeWords(node: JsonSchemaNode): string {
  if (Array.isArray(node.enum)) return choiceWords(node.enum)
  if (node.const !== undefined) return JSON.stringify(node.const)
  const branches = (node.anyOf ?? node.oneOf) as JsonSchemaNode[] | undefined
  if (Array.isArray(branches)) return [...new Set(branches.map(nodeWords))].join(', or ')
  if (Array.isArray(node.type)) return [...new Set(node.type.map((type) => nodeWords({ ...node, type } as JsonSchemaNode)))].join(' or ')
  switch (node.type) {
    case 'string':
      return textWords(node)
    case 'integer':
      return numberWords(node, 'a whole number')
    case 'number':
      return numberWords(node, 'a number')
    case 'boolean':
      return 'true or false'
    case 'null':
      return 'null'
    case 'array':
      return `a list of ${nodeWords((node.items ?? {}) as JsonSchemaNode)}`
    case 'object':
      return objectWords(node)
    default:
      return 'a value'
  }
}

export function takesWords(schemas: readonly Schema[]): string {
  const said = schemas.map((schema) => {
    try {
      return nodeWords(toJsonSchema(schema as Parameters<typeof toJsonSchema>[0]))
    } catch {
      return 'a value'
    }
  })
  return [...new Set(said)].join(', or ') || 'a value'
}

export function describedWords(schemas: readonly Schema[]): string {
  const described = schemas.map((schema) => fieldDescription(schema, [])).find((text) => text !== undefined)
  if (!described) return ''
  const text = flatWords(described).replace(/\.$/, '')
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text
}

export function givenWords(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > 80 ? `${text.slice(0, 79)}…` : text
}
