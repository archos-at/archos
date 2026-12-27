import { type Row, cell, clip, firstCell, isEmpty, isLong, label, plain, quoted } from './cell'
import { isRecord } from '../json-record'
import type { Section } from './page'

export interface Column {
  readonly label: string
  readonly keys: readonly string[]
  readonly of: (row: Row) => unknown
}

export interface Table {
  readonly section: Section
  readonly shared: readonly string[]
  readonly cut: boolean
}

const HIDDEN_IN_LISTS: ReadonlySet<string> = new Set([
  'organizationId',
  'collectionName',
  'storageKey',
  'objectKey',
  'embedding',
  'score',
  'contentHash',
  'ingestedSha256',
  'currentSha256',
  'audienceVersion',
])

const USER_ID = /^(.+)UserId$/

export function isHiddenInLists(key: string, row: Row): boolean {
  const person = USER_ID.exec(key)?.[1]
  return HIDDEN_IN_LISTS.has(key) || (person !== undefined && !isEmpty(row[`${person}Name`]))
}

const SHARED_CHARS = 80
const BELOW = 'below'

const isLead = (column: Column): boolean => column.keys.includes('id')

function sharedColumn(column: Column, rows: readonly Row[]): string | null {
  if (rows.length < 2 || isLead(column)) return null
  const first = plain(column.of(rows[0] as Row))
  if (first === '' || first.length > SHARED_CHARS || first.includes(';')) return null
  return rows.every((row) => plain(column.of(row)) === first) ? `${column.label} ${first}` : null
}

const filled = (column: Column, rows: readonly Row[]): boolean => rows.some((row) => !isEmpty(column.of(row)))

export function table(rows: readonly Row[], columns: readonly Column[], title?: string): Table {
  const shown = columns.filter((column) => filled(column, rows))
  const shared = new Map(shown.map((column) => [column, sharedColumn(column, rows)]))
  const varying = shown.filter((column) => shared.get(column) === null)
  const kept = varying.length > 0 ? varying : shown
  const header = kept.map((column) => column.label).join(' | ')
  const line = (row: Row) => kept.map((column, at) => (at === 0 ? firstCell : cell)(column.of(row))).join(' | ')
  return {
    section: { lead: title === undefined ? header : `${title}\n${header}`, blocks: rows.map(line) },
    shared: varying.length > 0 ? shown.flatMap((column) => shared.get(column) ?? []) : [],
    cut: rows.some((row) => kept.some((column) => isLong(column.of(row)))),
  }
}

function below(key: string, value: unknown): string {
  const many = Array.isArray(value) ? value.filter((item) => !isEmpty(item)) : null
  if (!many) return `${label(key)}:\n${quoted(typeof value === 'string' ? value : plain(value))}`
  return `${label(key)} (${many.length}):\n${many.map((item) => quoted(plain(item))).join('\n')}`
}

const short = (value: unknown): unknown => (isLong(value) ? BELOW : value)

function dataColumns(rows: readonly Row[], urlColumn = false): Column[] {
  const keys = new Set(rows.flatMap((row) => Object.keys(row).filter((key) => !isHiddenInLists(key, row))))
  const ordered = keys.has('id') ? ['id', ...[...keys].filter((key) => key !== 'id')] : [...keys]
  return ordered
    .filter((key) => key !== 'url' || urlColumn || hasManyLinks(rows))
    .map((key) => ({ label: label(key), keys: [key], of: (row) => short(row[key]) }))
}

export function wholeTable(rows: readonly Row[], title?: string, options: { urlColumn?: boolean } = {}): Table {
  const columns = dataColumns(rows, options.urlColumn === true)
  const { section, shared } = table(rows, columns, title)
  const blocks = section.blocks.map((line, at) => {
    const row = rows[at] as Row
    const hanging = columns.flatMap(({ keys: [key] }) => (key !== undefined && isLong(row[key]) ? [below(key, row[key])] : []))
    return [line, ...hanging].join('\n')
  })
  return { section: { ...section, blocks }, shared, cut: false }
}

const OWN_ID = /^id$|Id$/
const MAX_LINK_PATTERNS = 3

function linkPatterns(rows: readonly Row[]): string[] {
  const patterns = new Set<string>()
  for (const row of rows) {
    if (typeof row.url !== 'string' || !/^https?:\/\/\S+$/.test(row.url)) continue
    const ids = Object.entries(row).filter(([key, value]) => OWN_ID.test(key) && typeof value === 'string' && value !== '')
    patterns.add(ids.reduce((url, [key, value]) => url.replaceAll(encodeURIComponent(value as string), `<${label(key)}>`), clip(row.url, 2_000)))
  }
  return [...patterns]
}

export const hasManyLinks = (rows: readonly Row[]): boolean => linkPatterns(rows).length > MAX_LINK_PATTERNS

export const pageLinks = (rows: readonly Row[]): string[] => (hasManyLinks(rows) ? [] : linkPatterns(rows).map((pattern) => `Open one: ${pattern}`))

export const recordsIn = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : [])
