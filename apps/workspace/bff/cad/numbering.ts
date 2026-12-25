import { UnprocessableError } from '@/lib/api/errors'
import { guidKey } from './change-selection'
import type { CadElements } from './read-wire'
import type { CadChangeInput, CadNumbering } from './wire'

type Rows = CadElements['rows']

const LAST_DIGITS = /\d+(?=\D*$)/

export function numberAt(first: string, at: number): string {
  return first.replace(LAST_DIGITS, (digits) => String(BigInt(digits) + BigInt(at)).padStart(digits.length, '0'))
}

function inGivenOrder(rows: Rows, guids: readonly string[]): Rows {
  const places = new Map(guids.map((guid, at) => [guidKey(guid), at]))
  return [...rows].sort((one, other) => (places.get(guidKey(one.guid)) ?? 0) - (places.get(guidKey(other.guid)) ?? 0))
}

export function numbered({ property, first, walk, guids = [] }: CadNumbering, found: Rows, leftOut: ReadonlySet<string>): CadChangeInput['properties'] {
  const rows = (walk ? found : inGivenOrder(found, guids)).filter((row) => !leftOut.has(guidKey(row.guid)))
  if (rows.length === 0) throw new UnprocessableError(`No element matches the numbering from ${first}. Nothing was changed.`, { reason: 'invalid', changed: 'none' })
  return rows.map(({ guid }, at) => ({ guid, property, value: numberAt(first, at) }))
}
