import { type Row, isEmpty, isJsonSchema, isLong, label, oneLine, plain, quoted, quotedWord } from './cell'
import type { Section } from './page'
import { type Table, pageLinks, recordsIn, wholeTable } from './table'
import { isRecord } from '../json-record'
import { returnedFiles, returnedPaths } from './server-files'

export interface Shape {
  readonly head: string
  readonly shared?: string
  readonly sections: readonly Section[]
  readonly links: readonly string[]
}

const CURSOR_KEYS: ReadonlySet<string> = new Set(['nextCursor', 'cursor', 'hasMore', 'nextOffset'])
const TOTAL_KEYS = ['total', 'totalCount'] as const
const NAME_KEYS = ['name', 'title', 'displayName', 'filename', 'fileName', 'subject'] as const
const UNSAID: ReadonlySet<string> = new Set(['organizationId', 'storageKey', 'objectKey', 'embedding', 'drawnCards', 'regions'])
const NAMELESS_LISTS: ReadonlySet<string> = new Set(['result', 'results', 'items', 'data', 'rows', 'hits', 'entries', 'list'])
const INLINE_RECORD_CHARS = 160
const SMALL_BESIDE_CHARS = 600
const ROUTE_VERBS = /-(?:get|list|search|status|export|query|read|look|preview|check|compare)$/

export function nounOfRoute(name: string): string {
  return name.replace(ROUTE_VERBS, '').replace(/-/g, ' ')
}

export const words = (key: string): string => key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase()

export function plural(noun: string): string {
  if (/(?:s|ss|data|content|history|log|knowledge|memory)$/.test(noun)) return noun
  return /[^aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`
}

function singular(noun: string): string {
  if (/ies$/.test(noun)) return `${noun.slice(0, -3)}y`
  return /[^s]s$/.test(noun) ? noun.slice(0, -1) : noun
}

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

const ORDERS = [
  { keys: ['createdAt', 'uploadedAt', 'startedAt', 'receivedAt', 'sentAt', 'date'], down: 'newest first', up: 'oldest first' },
  { keys: ['updatedAt', 'lastActivityAt'], down: 'last changed first', up: 'longest unchanged first' },
] as const

function sorted(values: readonly string[]): 'up' | 'down' | null {
  if (values.length < 3 || new Set(values).size < 2) return null
  if (values.every((value, at) => at === 0 || (values[at - 1] as string) >= value)) return 'down'
  return values.every((value, at) => at === 0 || (values[at - 1] as string) <= value) ? 'up' : null
}

export function orderOf(rows: readonly Row[]): string {
  for (const { keys, down, up } of ORDERS) {
    for (const key of keys) {
      const values = rows.map((row) => row[key])
      if (!values.every((value): value is string => typeof value === 'string' && /^\d{4}-/.test(value))) continue
      const direction = sorted(values)
      if (direction) return `, ${direction === 'down' ? down : up}`
    }
  }
  const names = rows.map((row) => row.name ?? row.title)
  if (names.length < 3 || !names.every((name): name is string => typeof name === 'string')) return ''
  return names.every((name, at) => at === 0 || (names[at - 1] as string).localeCompare(name, 'de') <= 0) ? ', by name' : ''
}

export interface Counted {
  readonly shown: number
  readonly noun: string
  readonly total?: number
  readonly atLeast?: boolean
  readonly more?: boolean
  readonly order?: string
}

export function countLine({ shown, noun, total, atLeast, more, order = '' }: Counted): string {
  if (shown === 0 && !more && !total) return `No ${noun}.`
  const said = total === 1 || (total === undefined && shown === 1) ? singular(noun) : noun
  const whole = total !== undefined && (total > shown || atLeast)
  const count = whole ? `${shown} of ${atLeast ? 'at least ' : ''}${total} ${said}` : `${shown} ${said}`
  return `${count}${order}${more ? ', more follow' : ''}.`
}

export const sharedLine = (shared: readonly string[]): string | undefined =>
  shared.length > 0 ? `All rows: ${shared.join('; ')}.` : undefined

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value) && recordsIn(value).length > 0

function unwrapped(body: Row): { key: string; value: unknown } | null {
  const kept = Object.entries(body).filter(([key, value]) => !(CURSOR_KEYS.has(key) && isEmpty(value)))
  if (kept.length !== 1) return null
  const [key, value] = kept[0] as [string, unknown]
  return Array.isArray(value) || isRecord(value) ? { key, value } : null
}

const hasLines = (value: unknown): boolean => typeof value === 'string' && value.trim().includes('\n')

function bulletBlock(value: unknown): string {
  if (Array.isArray(value) && value.some(hasLines)) return quoted(value.map(String).join('\n'))
  return isLong(value) ? quoted(plain(value)) : `- ${plain(value)}`
}

export function sharedInLead({ section, shared }: Table): Section {
  if (shared.length === 0 || section.lead === undefined) return section
  const [named, ...header] = section.lead.split('\n')
  return { ...section, lead: [`${named} ${sharedLine(shared)}`, ...header].join('\n') }
}

function listSections(title: string, values: readonly unknown[]): Section[] {
  const given = values.filter((value) => !isEmpty(value))
  const rows = recordsIn(given)
  const files = returnedFiles(rows)
  if (files && rows.length === given.length) return titled(`${title} (${rows.length})`, files)
  if (rows.length < given.length) return [{ lead: `${title} (${given.length})`, blocks: given.map(bulletBlock) }]
  return [sharedInLead(wholeTable(rows, `${title} (${rows.length})${orderOf(rows)}:`, { urlColumn: true }))]
}

const titled = (title: string, { head, sections }: NonNullable<ReturnType<typeof returnedFiles>>): Section[] => [{ blocks: [[`${title}:`, ...head].join('\n')] }, ...sections]

function longText(value: unknown): string {
  if (typeof value === 'string') return value
  return Array.isArray(value) ? value.map(plain).join('\n') : plain(value)
}

function fields(row: Row, path: string, skip: ReadonlySet<string>): { lines: string[]; sections: Section[] } {
  const lines: string[] = []
  const sections: Section[] = []
  for (const [key, value] of Object.entries(row)) {
    if (isEmpty(value) || UNSAID.has(key) || skip.has(key)) continue
    const at = `${path}${label(key)}`
    const paths = Array.isArray(value) ? returnedPaths(value) : null
    if (paths) sections.push({ lead: `${at}:`, blocks: paths })
    else if (isList(value)) sections.push(...listSections(at, value))
    else if (isRecord(value) && !isJsonSchema(value) && (plain(value).length > INLINE_RECORD_CHARS || Object.values(value).some(isList))) {
      const nested = fields(value, `${at}.`, new Set())
      lines.push(...nested.lines)
      sections.push(...nested.sections)
    } else lines.push(isLong(value) || hasLines(value) ? `${at}:\n${quoted(longText(value))}` : `${at}: ${plain(value)}`)
  }
  return { lines, sections }
}

export function recordSections(row: Row, skip: ReadonlySet<string> = new Set()): Section[] {
  const { lines, sections } = fields(row, '', skip)
  return [...(lines.length > 0 ? [{ blocks: lines }] : []), ...sections]
}

const isTextAnswer = (row: Row): boolean => isLong(row.result) || hasLines(row.result)

function listShape(noun: string, rows: readonly Row[], more: boolean, total?: number, beside: Row = {}): Shape {
  const files = returnedFiles(rows)
  if (files) return { head: [countLine({ shown: rows.length, noun, total, more }), ...files.head].join('\n'), sections: [...recordSections(beside), ...files.sections], links: [] }
  if (rows.some(isTextAnswer)) return { head: countLine({ shown: rows.length, noun, total, more }), sections: rows.flatMap((row, at) => fields({ [`${at + 1}`]: row }, '', new Set())).flatMap(({ lines, sections: below }) => [...lines.map((line) => ({ blocks: [line] })), ...below]), links: [] }
  const { section, shared }: Table = wholeTable(rows)
  const links = pageLinks(rows)
  return {
    head: countLine({ shown: rows.length, noun, total, more, order: orderOf(rows) }),
    shared: sharedLine(shared),
    sections: [...recordSections(beside), ...(rows.length > 0 ? [section] : [])],
    links,
  }
}

const numberAt = (body: Row, keys: readonly string[]): number | undefined =>
  keys.map((key) => body[key]).find((value): value is number => typeof value === 'number')

export const moreFollow = (body: unknown): boolean =>
  isRecord(body) && (body.hasMore === true || (typeof body.nextCursor === 'string' && body.nextCursor !== '') || typeof body.nextOffset === 'number')

function mainList(body: Row): [string, readonly unknown[]] | null {
  const lists = Object.entries(body).filter(
    (entry): entry is [string, unknown[]] => Array.isArray(entry[1]) && entry[1].length > 0
  )
  const size = (value: readonly unknown[]) => plain(value).length
  const main = lists.toSorted((a, b) => size(b[1]) - size(a[1]))[0]
  if (!main) return null
  const beside = plain(Object.fromEntries(Object.entries(body).filter(([key]) => key !== main[0]))).length
  return beside > Math.max(size(main[1]), SMALL_BESIDE_CHARS) ? null : main
}

const isThing = (body: Row): boolean => typeof body.id === 'string' || NAME_KEYS.some((key) => typeof body[key] === 'string')

function recordShape(noun: string, body: Row): Shape {
  const named = NAME_KEYS.find((key) => typeof body[key] === 'string' && !isEmpty(body[key]) && !isLong(body[key]))
  const links = pageLinks([body]).length > 0 ? [`Open it: ${oneLine(String(body.url))}`] : []
  const skip = new Set([...CURSOR_KEYS].filter((key) => isEmpty(body[key])).concat(links.length > 0 ? ['url'] : []))
  return {
    head: `${sentence(noun)}${named ? ` ${quotedWord(String(body[named]))}` : ''}.`,
    sections: recordSections(body, skip),
    links,
  }
}

const listNoun = (key: string, noun: string): string => (NAMELESS_LISTS.has(key) ? plural(noun) : words(key))

function arrayShape(noun: string, values: readonly unknown[], more: boolean): Shape {
  const given = values.filter((value) => !isEmpty(value))
  const rows = recordsIn(given)
  if (rows.length === given.length) return listShape(noun, rows, more)
  return { head: countLine({ shown: given.length, noun, more }), sections: [{ blocks: given.map(bulletBlock) }], links: [] }
}

export function shapeOf(body: unknown, noun: string): Shape {
  if (isEmpty(body)) return { head: `${sentence(noun)}: nothing here.`, sections: [], links: [] }
  if (Array.isArray(body)) return arrayShape(plural(noun), body, false)
  if (!isRecord(body)) {
    const text = String(body)
    return { head: `${sentence(noun)}:`, sections: [{ blocks: typeof body === 'string' ? quoted(text).split('\n') : [text] }], links: [] }
  }
  const wrapper = unwrapped(body)
  if (wrapper && Array.isArray(wrapper.value)) return arrayShape(listNoun(wrapper.key, noun), wrapper.value, false)
  if (wrapper && isRecord(wrapper.value)) return recordShape(noun, wrapper.value)
  const main = isThing(body) ? null : mainList(body)
  if (!main) return recordShape(noun, body)
  const [key, values] = main
  const said = new Set<string>([key, ...CURSOR_KEYS, ...TOTAL_KEYS])
  const beside = Object.fromEntries(Object.entries(body).filter(([other]) => !said.has(other)))
  const rows = recordsIn(values)
  if (rows.length < values.length) return recordShape(noun, body)
  return listShape(listNoun(key, noun), rows, moreFollow(body), numberAt(body, TOTAL_KEYS), beside)
}
