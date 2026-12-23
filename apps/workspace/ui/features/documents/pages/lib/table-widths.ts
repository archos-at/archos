declare module 'mdast' {
  interface TableData {
    widths?: readonly number[]
  }
}

export type ColumnWidths = readonly number[]

const WHOLE = 100
const NARROWEST = 3
const NARROWEST_REM = 2.5
const COLUMN_REM = 6
const READABLE_REM = 6
const ROOMY_REM = 9
const PAGE_REM = 40
const WIDTHS_ROW = /^[\s>]*\|((?: :?-+:? \|)+)\s*$/

const sum = (values: ColumnWidths): number => values.reduce((total, value) => total + value, 0)

export function sharesOf(measured: readonly (number | null | undefined)[]): ColumnWidths | null {
  const known = measured.filter((width): width is number => typeof width === 'number' && width > 0)
  if (known.length === 0 || measured.length < 2 || measured.length * NARROWEST > WHOLE) return null
  const usual = sum(known) / known.length
  const widths = measured.map((width) => (typeof width === 'number' && width > 0 ? width : usual))
  const exact = widths.map((width) => (width / sum(widths)) * WHOLE)
  const shares = exact.map((share) => Math.max(NARROWEST, Math.floor(share)))
  const step = sum(shares) < WHOLE ? 1 : -1
  while (sum(shares) !== WHOLE) {
    const owed = shares.map((share, column) => (step === -1 && share === NARROWEST ? -Infinity : step * ((exact[column] ?? 0) - share)))
    const next = owed.indexOf(Math.max(...owed))
    shares[next] = (shares[next] ?? 0) + step
  }
  return shares
}

export function widthsWritten(table: string): ColumnWidths | null {
  const marks = WIDTHS_ROW.exec(table.split('\n', 2)[1] ?? '')?.[1]
  if (!marks) return null
  const lengths = marks.split('|').slice(0, -1).map((mark) => mark.trim().length)
  return lengths.length > 1 && lengths.every((length) => length >= NARROWEST) && sum(lengths) === WHOLE ? lengths : null
}

export function movedBorder(widths: ColumnWidths, column: number, by: number, narrowest: number): ColumnWidths {
  const [before, after] = [widths[column] ?? 0, widths[column + 1] ?? 0]
  const moved = Math.max(Math.min(0, narrowest - before), Math.min(Math.max(0, after - narrowest), by))
  return widths.map((width, at) => (at === column ? width + moved : at === column + 1 ? width - moved : width))
}

export const percentOf = (widths: ColumnWidths): string[] => widths.map((width) => `${(width / sum(widths)) * WHOLE}%`)

/** Wide enough that words stay whole where the page is narrow, never so wide that a table with one slim column leaves a page at desk width. */
export function roomFor(widths: ColumnWidths): string {
  const slimmest = sum(widths) / Math.min(...widths)
  const readable = Math.min(READABLE_REM * slimmest, ROOMY_REM * widths.length, PAGE_REM)
  return `${Math.max(readable, NARROWEST_REM * slimmest, COLUMN_REM * widths.length)}rem`
}
