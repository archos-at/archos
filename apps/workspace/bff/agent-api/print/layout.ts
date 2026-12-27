import { isRecord } from '../json-record'
import type { DoorCall } from './call'
import { day, isEmpty, quotedWord, type Row } from './cell'
import type { Elsewhere } from './left-out'
import type { Section } from './page'
import { moreFollow, sharedInLead, words } from './shape'
import { type Column, recordsIn, table } from './table'

export interface Layout {
  readonly noun: string
  readonly rows: readonly Row[]
  readonly columns: readonly Column[]
  readonly total?: number
  readonly atLeast?: boolean
  readonly more?: boolean
  readonly head?: readonly string[]
  readonly facts?: readonly string[]
  readonly opening?: readonly Section[]
  readonly sections?: readonly Section[]
  readonly notes?: readonly string[]
  readonly aside?: readonly string[]
  readonly next?: readonly Readonly<Record<string, unknown>>[]
  readonly calls?: readonly string[]
  readonly kind?: string
  readonly record?: boolean
  readonly elsewhere?: readonly Elsewhere[]
}

export type Chosen = (body: Row, call: DoorCall) => Layout | null

export function column(label: string, keys: string | readonly string[] = label, of?: (row: Row) => unknown): Column {
  const list = typeof keys === 'string' ? [keys] : keys
  return { label, keys: list, of: of ?? ((row) => list.map((key) => row[key]).find((value) => !isEmpty(value))) }
}

export const dayColumn = (label: string, key: string): Column => column(label, key, (row) => day(row[key]))

export const at = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)

export const within = (label: string, key: string, inner: string): Column => column(label, key, (row) => at(row[key], inner))

export function totalOf(body: Row): number | undefined {
  return typeof body.total === 'number' ? body.total : undefined
}

export const list =
  (key: string, noun: string, columns: readonly Column[], beside: (body: Row) => Partial<Layout> = () => ({})): Chosen =>
  (body) => (Array.isArray(body[key]) ? { noun, rows: recordsIn(body[key]), columns, total: totalOf(body), more: moreFollow(body), ...beside(body) } : null)

const NAME_KEYS = ['displayName', 'name', 'filename'] as const

export const record =
  (noun: string, recordIn: (body: Row) => unknown, columns: readonly Column[], elsewhere: (row: Row) => readonly Elsewhere[]): Chosen =>
  (body) => {
    const row = recordIn(body)
    if (!isRecord(row) || typeof row.id !== 'string') return null
    const nameKey = NAME_KEYS.find((key) => !isEmpty(row[key]))
    const nameColumn = nameKey === undefined ? [] : [{ label: nameKey, keys: [nameKey], of: () => undefined }]
    const head = nameKey === undefined ? `${noun}.` : `${noun} ${quotedWord(String(row[nameKey]))}.`
    return { noun, record: true, head: [head], rows: [row], columns: [...columns, ...nameColumn], elsewhere: elsewhere(row) }
  }

export const counted = (value: unknown): string[] =>
  isRecord(value) ? Object.entries(value).flatMap(([key, count]) => (typeof count === 'number' && count > 0 ? [`${count} ${words(key)}`] : [])) : []

export const byteSize = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`

export const namesOf = (people: unknown): string =>
  (Array.isArray(people) ? people : []).map((person) => at(person, 'name')).filter((name) => !isEmpty(name)).join(', ')

export function unconfirmedNewer(newest: unknown): string | null {
  const standing = at(newest, 'standing')
  if (standing !== 'open' && standing !== 'unclear') return null
  return [at(newest, 'id'), at(newest, 'index'), standing === 'unclear' ? 'unclear' : null].filter((part) => !isEmpty(part)).join(' ')
}

export const onlyFrom = (body: Row, which: string): string[] => (typeof body.since === 'string' ? [`Only ${which} from ${body.since} on.`] : [])

export const countOf = (count: unknown, one: string, many: string): string[] => (typeof count === 'number' && count > 0 ? [`${count} ${count === 1 ? one : many}`] : [])

export const factLine = (where: string, counts: readonly string[]): Partial<Layout> => (counts.length > 0 ? { facts: [`${where}: ${counts.join(', ')}.`] } : {})

export function titled(rows: readonly Row[], columns: readonly Column[], title: string): Section {
  return sharedInLead(table(rows, columns, `${title} (${rows.length}):`))
}
