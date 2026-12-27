import type { PhrasingContent, RootContent, Table, TableCell } from 'mdast'
import type { ExportedPage, ExportedTable } from './page-export'
import { nameKey } from './exported-name'
import { oneLine } from './page-words'
import { valueWords, type LinkIn } from './value-words'

export const MAX_TABLE_CELLS = 3_000
export const MAX_TABLE_CHARACTERS = 200_000

const charactersIn = (rows: readonly (readonly string[])[]): number => rows.reduce((sum, row) => sum + row.reduce((length, value) => length + value.length, 0), 0)

export const fitsInAPage = ({ headers, rows }: ExportedTable): boolean =>
  (rows.length + 1) * headers.length <= MAX_TABLE_CELLS && charactersIn(rows) <= MAX_TABLE_CHARACTERS

const propertiesFound = ({ text }: ExportedPage, { headers }: ExportedTable, row: readonly string[]): number =>
  headers.filter((header, column) => row[column] && text.includes(`${header}: ${row[column]}`)).length

/** The page each row of a table was written as; rows with one title are told apart by their properties. */
export function rowPagesOf(table: ExportedTable, children: readonly ExportedPage[]): (ExportedPage | null)[] {
  const waiting = new Map<string, ExportedPage[]>()
  for (const page of children) waiting.set(nameKey(page.title), [...(waiting.get(nameKey(page.title)) ?? []), page])
  return table.rows.map((row) => {
    const candidates = waiting.get(nameKey(row[0] ?? '')) ?? []
    const [best] = candidates.length > 1 ? [...candidates].sort((one, other) => propertiesFound(other, table, row) - propertiesFound(one, table, row)) : candidates
    if (!best) return null
    waiting.set(nameKey(row[0] ?? ''), candidates.filter((page) => page !== best))
    return best
  })
}

const cell = (children: PhrasingContent[]): TableCell => ({ type: 'tableCell', children: oneLine(children) })

export function tableBlock({ headers, rows }: ExportedTable, titleOf: (row: number, title: string) => PhrasingContent[], linkIn: LinkIn): RootContent {
  const value = (written: string | undefined): PhrasingContent[] => valueWords((written ?? '').replace(/\s*\n\s*/g, ', '), linkIn)
  const table: Table = {
    type: 'table',
    align: headers.map(() => null),
    children: [
      { type: 'tableRow', children: headers.map((header) => cell([{ type: 'text', value: header }])) },
      ...rows.map((row, at) => ({
        type: 'tableRow' as const,
        children: headers.map((_, column) => cell(column === 0 ? titleOf(at, row[0] ?? '') : value(row[column]))),
      })),
    ],
  }
  return table
}
