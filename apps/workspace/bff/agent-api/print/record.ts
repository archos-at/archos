import { type Row, isEmpty, isLong, plain, quoted } from './cell'
import type { Section } from './page'
import { sharedInLead } from './shape'
import { type Column, recordsIn, wholeTable } from './table'

function fieldBlock(name: string, value: unknown): string {
  if (!isLong(value)) return `${name}: ${plain(value)}`
  return `${name}:\n${quoted(typeof value === 'string' ? value : plain(value))}`
}

export function recordSections(row: Row, columns: readonly Column[]): Section[] {
  const fields = columns.map((column) => ({ name: column.label, value: column.of(row) })).filter(({ value }) => !isEmpty(value))
  const isTable = (value: unknown): boolean => Array.isArray(value) && recordsIn(value).length === value.length
  const lines = fields.filter(({ value }) => !isTable(value)).map(({ name, value }) => fieldBlock(name, value))
  const tables = fields.filter(({ value }) => isTable(value)).map(({ name, value }) => {
    const rows = recordsIn(value)
    return sharedInLead(wholeTable(rows, `${name} (${rows.length}):`))
  })
  return [...(lines.length > 0 ? [{ blocks: [lines.join('\n')] }] : []), ...tables]
}
