import { blocksOfExport, fileCard, writeBlocks } from './export-blocks'
import type { FindDestination } from './export-destinations'
import { fitsInAPage, rowPagesOf, tableBlock } from './export-table'
import type { ExportedPage, ExportedTable } from './page-export'
import type { PageTarget, TargetOf } from './page-target'
import { linkIn, linkOf, text } from './page-words'
import { propertiesBlock, rowText } from './row-properties'

export interface PageTextInput {
  readonly page: ExportedPage
  readonly children: readonly ExportedPage[]
  readonly table: ExportedTable | null
  readonly find: FindDestination
  readonly targetOf: TargetOf
  readonly targetOfPage: (page: ExportedPage) => PageTarget
  readonly wholeFile: PageTarget | null
}

const holdsIn = (find: FindDestination, page: ExportedPage) => (destination: string): boolean => {
  if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(destination)) return false
  const { kind } = find(destination, page.directory)
  return kind === 'page' || kind === 'file'
}

function tableText({ children, targetOf, targetOfPage }: PageTextInput, table: ExportedTable): string {
  if (table.headers.length === 0) return ''
  const rows = rowPagesOf(table, children)
  const titleOf = (row: number, title: string) => {
    const own = rows[row]
    return own ? linkOf(targetOfPage(own), title || own.title) : text(title)
  }
  return writeBlocks([tableBlock(table, titleOf, linkIn(targetOf))])
}

/** What a page of the export says as a page here; `table` is the one it is a row of. */
export function pageText(input: PageTextInput): string {
  const { page, table, find, targetOf, wholeFile } = input
  if (wholeFile) return wholeFile.kind === 'file' ? writeBlocks([fileCard(wholeFile.href, wholeFile.name)]) : ''
  if (page.table) return fitsInAPage(page.table) ? tableText(input, page.table) : ''
  const row = table ? rowText(page.text, table.headers) : { properties: [], text: page.text }
  return writeBlocks([...propertiesBlock(row, linkIn(targetOf)), ...blocksOfExport(row.text, targetOf, holdsIn(find, page))])
}
