import { Fragment, type Attrs, type Node as PageNode } from '@tiptap/pm/model'
import { commonPairs } from './align'
import { cellAt, widthOf, type ColumnNow, type Match } from './match'
import { isEmpty, keyOf, spokenBy, type Place } from './places'
import { SIDES, both, inOrder, type Both, type Step } from './sides'

export interface TableParts {
  readonly matches: Both<Match>
  readonly placedBy: (base: Place) => number | null
  readonly cell: (base: Place, now: Both<Place>) => { attrs: Attrs; line: PageNode }
}

type Row = Step<Place, Place>
type Column = Step<number, number>
const NONE = new Map<number, ColumnNow>()

const isInBoth = (now: Both<unknown>): boolean => now[0] !== null && now[1] !== null

export function mergedTable(base: Place, now: Both<Place>, attrs: Attrs, { matches, placedBy, cell }: TableParts): PageNode | null {
  const { schema } = base.node.type
  const { tableRow, tableCell, tableHeader, paragraph } = schema.nodes
  if (!tableRow || !tableCell || !tableHeader || !paragraph) return null
  const keysOf = (rows: readonly Place[], side: 0 | 1): string[] => rows.map((row, at) => (matches[side].baseOf.has(row) ? `moved ${side} ${at}` : keyOf(row.node)))

  const rowsOfBase = base.children
  const allRows: Row[] = inOrder(rowsOfBase, [now[0].children, now[1].children], {
    stays: both((side) => (row) => {
      const before = matches[side].baseOf.get(row)
      return before && !matches[side].moved.has(before) ? rowsOfBase.indexOf(before) : null
    }),
    shared: (one, other) => commonPairs(keysOf(one, 0), keysOf(other, 1)),
    isBlank: (row) => isEmpty(row.node),
  }).flatMap((row): Row[] => {
    if (row.base) return placedBy(row.base) === null ? [row] : []
    const side = row.now[0] ? 0 : 1
    const moved = matches[side].baseOf.get(row.now[side] as Place)
    if (!moved) return [row]
    return placedBy(moved) === side ? [{ base: moved, now: both((of) => matches[of].nowOf.get(moved) ?? null) }] : []
  })

  const columnsNow = both((side) => matches[side].columns.get(base) ?? NONE)
  const columnBases = both((side) => new Map([...columnsNow[side]].map(([before, { index, isMoved }]) => [index, { before, isMoved }] as const)))
  const saidDown = (side: 0 | 1, column: number): string => JSON.stringify(rowsOfBase.map((row) => cellAt(matches[side].nowOf.get(row), column)?.node.textContent ?? ''))
  const columnPlacedBy = (before: number): number | null => SIDES.find((side) => columnsNow[side].get(before)?.isMoved) ?? null
  const indices = (table: Place): number[] => Array.from({ length: widthOf(table) }, (_, index) => index)
  const allColumns: Column[] = inOrder(indices(base), [indices(now[0]), indices(now[1])], {
    stays: both((side) => (column) => {
      const known = columnBases[side].get(column)
      return known && !known.isMoved ? known.before : null
    }),
    shared: (one, other) => commonPairs(...(both((side) => [one, other][side]?.map((column) => (columnBases[side].has(column) ? `moved ${side} ${column}` : saidDown(side, column))) ?? []) as [string[], string[]])),
    isBlank: (column) => rowsOfBase.every((row) => (cellAt(matches[0].nowOf.get(row), column)?.node.textContent ?? '') === ''),
  }).flatMap((column): Column[] => {
    if (column.base !== null) return columnPlacedBy(column.base) === null ? [column] : []
    const side = column.now[0] !== null ? 0 : 1
    const moved = columnBases[side].get(column.now[side] as number)
    if (!moved) return [column]
    return columnPlacedBy(moved.before) === side ? [{ base: moved.before, now: both((of) => columnsNow[of].get(moved.before)?.index ?? null) }] : []
  })

  const rows = allRows.filter((row) => {
    if (row.base === null || isInBoth(row.now)) return true
    const kept = row.now[0] ?? row.now[1]
    return kept !== null && spokenBy(kept.node).replace(/\s+/g, ' ') !== spokenBy(row.base.node).replace(/\s+/g, ' ') && saysMore(row.base, kept)
  })
  const columns = allColumns.filter((column) => {
    if (column.base === null || isInBoth(column.now)) return true
    const before = column.base
    return SIDES.some((side) => {
      const at = column.now[side]
      return at !== null && rows.some((row) => {
        const cellNow = cellAt(row.now[side], at)
        return cellNow !== null && !isEmpty(cellNow.node) && cellNow.node.textContent !== (cellAt(row.base, before)?.node.textContent ?? '')
      })
    })
  })
  if (rows.length === 0 || columns.length === 0) return null

  const settings: Attrs[] = []
  return schema.nodes.table?.create(
    attrs,
    rows.map((row, r) =>
      tableRow.create(
        null,
        Fragment.fromArray(
          columns.map((column, c) => {
            const before = row.base && column.base !== null ? cellAt(row.base, column.base) : null
            const cells = both((side) => (column.now[side] === null ? null : cellAt(row.now[side], column.now[side] as number)))
            const [one, other] = cells
            const kept = one ?? other
            const merged = before && one && other ? cell(before, [one, other]) : kept ? { attrs: kept.node.attrs, line: kept.node.child(0) } : null
            if (merged) settings[c] ??= merged.attrs
            return (r === 0 ? tableHeader : tableCell).create(merged?.attrs ?? settings[c] ?? null, merged?.line ?? paragraph.create())
          })
        )
      )
    )
  ) ?? null
}

function saysMore(before: Place, now: Place): boolean {
  const said = new Set(before.children.map(({ node }) => node.textContent))
  return now.children.some(({ node }) => node.textContent !== '' && !said.has(node.textContent))
}
