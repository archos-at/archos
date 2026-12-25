import { elementsIn, guidSet, isTouched } from './change-selection'
import type { CadChangeInput, CadChangeRow } from './wire'

export const COUNT = '{count}'

export interface TitledChange {
  input: Pick<CadChangeInput, 'title'>
  changes: readonly CadChangeRow[]
  leftOutRows: readonly CadChangeRow[]
}

export const countedIn = (title: string, rows: readonly CadChangeRow[]): string => title.replaceAll(COUNT, String(elementsIn(rows)))

const LEADING_NUMBER = /^(\s*)\d+(?=\s+(\S+))/
const MEASURES: ReadonlySet<string> = new Set(['mm', 'cm', 'dm', 'm', 'km', 'm²', 'm2', 'm³', 'm3', '°', '%', 'kg', 't', 'kN'])

/** A number the title starts with counts the elements, so it becomes the number the change really writes. A measure (`90 cm`) or a story (`2. OG`) stays as written. */
function withCountFirst(title: string): string {
  const found = LEADING_NUMBER.exec(title)
  return found && !MEASURES.has((found[2] ?? '').replace(/[.,;:]$/, '')) ? title.replace(LEADING_NUMBER, `$1${COUNT}`) : title
}

/** A title with the number of elements the rows hold, wherever it says `{count}` or starts with a count of its own. */
export const countedTitle = (title: string, rows: readonly CadChangeRow[]): string => countedIn(withCountFirst(title), rows)

export function rowsWritten({ changes, leftOutRows }: Pick<TitledChange, 'changes' | 'leftOutRows'>): CadChangeRow[] {
  const leftOut = guidSet(leftOutRows.flatMap((row) => row.guid ?? []))
  return changes.filter((row) => !isTouched(row, leftOut))
}

/** What the change does, counting the elements it writes and none of those the person left out. */
export const titleOf = (change: TitledChange): string => countedTitle(change.input.title, rowsWritten(change))
