import { ApiError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import { guidKey, guidSet } from './change-selection'
import { CAD_LIMITS, type CadChangeInput, type CadElements, type CadNumbering } from './wire'

type Rows = Pick<CadElements, 'rows' | 'total'>
type ReadRows = (input: Record<string, unknown>) => Promise<Record<string, unknown>>

const refused = (message: string): ApiError => new UnprocessableError(`${message} Nothing was changed.`, { reason: 'invalid', changed: 'none' })

const LAST_DIGITS = /\d+(?=\D*$)/

export function numberAt(first: string, at: number): string {
  return first.replace(LAST_DIGITS, (digits) => String(BigInt(digits) + BigInt(at)).padStart(digits.length, '0'))
}

function inGivenOrder({ rows }: Rows, guids: readonly string[]): Rows['rows'] {
  const places = new Map(guids.map((guid, at) => [guidKey(guid), at]))
  return [...rows].sort((one, other) => (places.get(guidKey(one.guid)) ?? 0) - (places.get(guidKey(other.guid)) ?? 0))
}

export function numbered(numbering: CadNumbering, found: Rows): CadChangeInput['properties'] {
  const { property, first, walk, guids = [], except } = numbering
  if (found.total > found.rows.length) throw refused(`One numbering takes at most ${CAD_LIMITS.rows} elements, and ${found.total} match.`)
  const skipped = guidSet(except)
  const rows = (walk ? found.rows : inGivenOrder(found, guids)).filter((row) => !skipped.has(guidKey(row.guid)))
  if (rows.length === 0) throw refused(`No element matches the numbering from ${first}.`)
  return rows.map(({ guid }, at) => ({ guid, property, value: numberAt(first, at) }))
}

function refuseTwice(numberings: readonly (CadChangeInput['properties'])[], given: CadChangeInput['properties']): void {
  const key = (one: { guid: string; property: string }) => `${guidKey(one.guid)} ${one.property}`
  const seen = new Map(given.map((one, at) => [key(one), `properties[${at}]`]))
  for (const [at, values] of numberings.entries()) {
    for (const one of values) {
      const other = seen.get(key(one))
      if (other) throw refused(`${other} and numbering[${at}] both set ${one.property} of element ${one.guid}. Keep one of them.`)
      seen.set(key(one), `numbering[${at}]`)
    }
  }
}

const isPage = (found: Record<string, unknown>): found is Record<string, unknown> & Rows => Array.isArray(found.rows) && typeof found.total === 'number'

/** The values a change sets, each numbering written out: what is kept, applied in part and taken back is plain values. */
export async function writtenOut(
  given: CadChangeInput['properties'],
  numbering: readonly CadNumbering[],
  readRows: ReadRows
): Promise<CadChangeInput['properties']> {
  const written: (CadChangeInput['properties'])[] = []
  for (const one of numbering) {
    const { property: _property, first: _first, except: _except, ...chosen } = one
    const found = await readRows({ ...chosen, limit: CAD_LIMITS.rows, offset: 0 })
    if (!isPage(found)) throw new UpstreamError('The CAD program sent elements that could not be read.')
    written.push(numbered(one, found))
  }
  refuseTwice(written, given)
  const all = [...given, ...written.flat()]
  if (all.length > CAD_LIMITS.propertyValues) throw refused(`One change sets at most ${CAD_LIMITS.propertyValues} values, and this one sets ${all.length}.`)
  return all
}
