import { isIdField } from '../id-sources'
import { type Row, isEmpty, label, plain } from './cell'
import type { Column } from './table'

export interface RowLinks {
  readonly notes: readonly string[]
  readonly columns: readonly Column[]
}

interface Linked {
  readonly row: Row
  readonly url: string | null
}

interface Opening {
  readonly kind: string
  readonly given: readonly boolean[]
  readonly pattern: string | null
}

const WEB_ADDRESS = /^https?:\/\/\S+$/
const MAX_URL_CHARS = 2_000
const NO_LINKS: RowLinks = { notes: [], columns: [] }
const LINK_PER_ROW: RowLinks = { notes: [], columns: [{ label: 'url', keys: ['url'], of: (row) => row.url }] }

const urlOf = ({ url }: Row): string | null => (typeof url === 'string' && url.length <= MAX_URL_CHARS && WEB_ADDRESS.test(url) ? url : null)

const isId = ({ keys }: Column): boolean => keys.length === 1 && isIdField(keys[0] as string)

const paramOf = (column: Column, row: Row): string => `${column.label}=${encodeURIComponent(plain(column.of(row)))}`

const holdsParam = (url: string, param: string): boolean => url.split(/[?&#]/).slice(1).includes(param)

const fillsParam = (column: Column, linked: readonly Linked[]): boolean =>
  linked.some(({ row, url }) => url !== null && !isEmpty(column.of(row)) && holdsParam(url, paramOf(column, row)))

function patternOf({ row, url }: Linked, ids: readonly Column[], params: readonly Column[]): string | null {
  if (url === null) return null
  const withParams = url
    .split(/(?=[?&#])/)
    .map((part) => {
      const column = params.find((each) => !isEmpty(each.of(row)) && part.slice(1) === paramOf(each, row))
      return column ? `${part.charAt(0)}${column.label}=<${label(column.label)}>` : part
    })
    .join('')
  return ids.reduce((pattern, column) => {
    const id = column.of(row)
    return typeof id === 'string' && id !== '' ? pattern.replaceAll(encodeURIComponent(id), `<${label(column.label)}>`) : pattern
  }, withParams)
}

function openingLine(opening: Opening, all: readonly Opening[], given: readonly Column[]): string {
  const alike = all.filter(({ kind }) => kind === opening.kind)
  const telling = given.flatMap((column, at) => (alike.some((other) => other.given[at] !== opening.given[at]) ? [`${opening.given[at] ? 'with' : 'without'} ${column.label}`] : []))
  const which = [opening.kind, telling.join(', ')].filter((part) => part !== '').join(' ')
  return `Open one${which === '' ? '' : ` (${which})`}: ${opening.pattern}`
}

export function rowLinks(rows: readonly Row[], columns: readonly Column[], kind?: Column): RowLinks {
  const linked = rows.map((row) => ({ row, url: urlOf(row) }))
  const urls = linked.flatMap(({ url }) => url ?? [])
  if (urls.length === 0 || columns.some(({ keys }) => keys.includes('url'))) return NO_LINKS
  if (rows.length === 1) return { notes: [`Open it: ${urls[0]}`], columns: [] }
  const ids = columns.filter(isId)
  const params = columns.filter((column) => !isId(column) && fillsParam(column, linked))
  const given = [...ids, ...params]
  const openings = new Map<string, Opening>()
  for (const each of linked) {
    const opening = { kind: kind ? plain(kind.of(each.row)) : '', given: given.map((column) => !isEmpty(column.of(each.row))), pattern: patternOf(each, ids, params) }
    const seen = JSON.stringify([opening.kind, opening.given])
    if ((openings.get(seen) ?? opening).pattern !== opening.pattern) return LINK_PER_ROW
    openings.set(seen, opening)
  }
  const all = [...openings.values()].filter(({ pattern }) => pattern !== null)
  const notes = [...new Set(all.map((opening) => openingLine(opening, all, given)))]
  return notes.join('').length < urls.join('').length ? { notes, columns: [] } : LINK_PER_ROW
}
