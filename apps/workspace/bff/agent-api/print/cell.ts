import { isRecord } from '../json-record'

export const MAX_CELL_CHARS = 300
export const EMPTY_CELL = '–'
const MAX_QUOTED_LINE_CHARS = 2_000

const INVISIBLE = /\p{Cf}/gu
const SPACES = /[\p{Cc}\p{Zl}\p{Zp}\s]+/gu
const VISIBLE = /[^\p{Cf}\p{Cc}\p{Zl}\p{Zp}\s]/u
const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|\+00:00)$/
const PLAIN_TOKEN = /^[\p{L}\p{N}_][\p{L}\p{N}_.:/@#+-]*$/u
const NEEDS_QUOTES = /[;,"()]|^$/

export type Row = Readonly<Record<string, unknown>>

export function oneLine(text: string): string {
  return text.replace(INVISIBLE, '').replace(SPACES, ' ').trim()
}

export function clip(text: string, max = MAX_CELL_CHARS): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`
}

export function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return !VISIBLE.test(value)
  if (Array.isArray(value)) return value.every(isEmpty)
  return isRecord(value) && Object.values(value).every(isEmpty)
}

export function day(value: unknown): unknown {
  return typeof value === 'string' ? (INSTANT.exec(value)?.[1] ?? value) : value
}

function word(text: string): string {
  const instant = INSTANT.exec(text)
  return instant ? `${instant[1]} ${instant[2]}Z` : oneLine(text)
}

export function quotedWord(text: string): string {
  const said = oneLine(text)
  const escaped = said.replace(/\\+|"/g, (found, at: number) => {
    if (found === '"') return '\\"'
    const next = said[at + found.length]
    return next === undefined || next === '"' ? found + found : found
  })
  return `"${escaped}"`
}

export const isJsonSchema = (value: Row): boolean => '$schema' in value || (isRecord(value.properties) && typeof value.type === 'string')

function inner(value: unknown): string {
  if (typeof value === 'string') {
    const said = word(value)
    return NEEDS_QUOTES.test(said) ? quotedWord(said) : said
  }
  if (Array.isArray(value)) return value.filter((item) => !isEmpty(item)).map(grouped).join(', ')
  if (isRecord(value)) return isJsonSchema(value) ? JSON.stringify(value) : pairs(value)
  return String(value)
}

const grouped = (value: unknown): string => (isRecord(value) || Array.isArray(value) ? `(${inner(value)})` : inner(value))

function pairs(value: Row): string {
  return Object.entries(value)
    .filter(([, item]) => !isEmpty(item))
    .map(([key, item]) => `${label(key)} ${grouped(item)}`)
    .join('; ')
}

export function plain(value: unknown): string {
  if (isEmpty(value)) return ''
  return typeof value === 'string' ? word(value) : inner(value)
}

export function label(key: string): string {
  return PLAIN_TOKEN.test(key) && !/^\p{Lu}|:$/u.test(key) ? key : quotedWord(key)
}

export function cell(value: unknown): string {
  const text = clip(plain(value))
  return text === '' ? EMPTY_CELL : text.replace(/(\\*)\|/g, '$1$1\\|')
}

export function firstCell(value: unknown): string {
  const text = cell(value)
  return text === EMPTY_CELL || (PLAIN_TOKEN.test(text) && !text.endsWith(':')) ? text : quotedWord(text)
}

function wrapped(line: string): string[] {
  const parts: string[] = []
  let rest = line
  while (rest.length > MAX_QUOTED_LINE_CHARS) {
    const space = rest.lastIndexOf(' ', MAX_QUOTED_LINE_CHARS)
    const at = space > MAX_QUOTED_LINE_CHARS / 2 ? space : MAX_QUOTED_LINE_CHARS
    const end = /[\uD800-\uDBFF]/.test(rest[at - 1] as string) ? at - 1 : at
    parts.push(rest.slice(0, end))
    rest = rest.slice(end).trimStart()
  }
  return [...parts, rest]
}

export function quoted(text: string): string {
  return text
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)
    .flatMap((line) => wrapped(line.replace(INVISIBLE, '').replace(/\p{Cc}+/gu, ' ').trimEnd()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')
}

export function isLong(value: unknown): boolean {
  if (typeof value === 'string' && value.length <= MAX_CELL_CHARS) return false
  return plain(value).length > MAX_CELL_CHARS
}
