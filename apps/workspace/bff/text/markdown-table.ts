export function isDelimiterRow(line: string): boolean {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  if (!inner.includes('-')) return false
  return inner.split('|').every((cell) => /^\s*:?-+:?\s*$/.test(cell))
}

const WHOLE_WIDTH = 100
const NARROWEST_SHARE = 3
const WIDTHS_ROW = /^[\s>]*\|((?: :?-+:? \|)+)\s*$/

/** The delimiter cells of a table are its column widths where they are 100 characters long together. */
export function widthsWritten(table: string): readonly number[] | null {
  const marks = WIDTHS_ROW.exec(table.split('\n', 2)[1] ?? '')?.[1]
  if (!marks) return null
  const lengths = marks.split('|').slice(0, -1).map((mark) => mark.trim().length)
  const whole = lengths.reduce((total, length) => total + length, 0)
  return lengths.length > 1 && lengths.every((length) => length >= NARROWEST_SHARE) && whole === WHOLE_WIDTH ? lengths : null
}
