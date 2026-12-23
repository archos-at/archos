import { elementsIn, guidSet, isTouched } from './change-selection'
import type { CadChangeInput, CadChangeRow } from './wire'

export const COUNT = '{count}'

export interface TitledChange {
  input: Pick<CadChangeInput, 'title'>
  changes: readonly CadChangeRow[]
  leftOutRows: readonly CadChangeRow[]
}

export const countedIn = (title: string, rows: readonly CadChangeRow[]): string => title.replaceAll(COUNT, String(elementsIn(rows)))

export function rowsWritten({ changes, leftOutRows }: Pick<TitledChange, 'changes' | 'leftOutRows'>): CadChangeRow[] {
  const leftOut = guidSet(leftOutRows.flatMap((row) => row.guid ?? []))
  return changes.filter((row) => !isTouched(row, leftOut))
}

/** What the change does, counting the elements it writes and none of those the person left out. */
export const titleOf = (change: TitledChange): string => countedIn(change.input.title, rowsWritten(change))
