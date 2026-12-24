import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap, addColumn, addRow, goToNextCell, isInTable, type TableRect } from '@tiptap/pm/tables'
import { sharesOf, type ColumnWidths } from './table-widths'

export const ALIGNMENTS = ['left', 'center', 'right'] as const

export interface CellPlace {
  readonly table: number
  readonly cell: number
  readonly column: number
  readonly row: number
  readonly columns: number
  readonly rows: number
  readonly align: string
  readonly hasWidths: boolean
}

const CELLS: ReadonlySet<string> = new Set(['tableCell', 'tableHeader'])

export function cellAt({ selection }: EditorState): CellPlace | null {
  const { $from } = selection
  for (let depth = $from.depth; depth > 1; depth -= 1) {
    const node = $from.node(depth)
    if (!CELLS.has(node.type.name)) continue
    const [table, cell] = [$from.before(depth - 2), $from.before(depth)]
    const map = TableMap.get($from.node(depth - 2))
    const { left, top } = map.findCell(cell - table - 1)
    return { table, cell, column: left, row: top, columns: map.width, rows: map.height, align: String(node.attrs.align ?? 'left'), hasWidths: hasWidths($from.node(depth - 2)) }
  }
  return null
}

const tableIn = (doc: PageNode, at: number): PageNode | null => {
  const table = doc.nodeAt(at)
  return table?.type.name === 'table' ? table : null
}

const rectOf = (table: PageNode, at: number): TableRect => {
  const map = TableMap.get(table)
  return { table, map, tableStart: at + 1, left: 0, top: 0, right: map.width, bottom: map.height }
}

const hasWidths = (table: PageNode): boolean => table.children.some((row) => row.children.some(({ attrs }) => attrs.colwidth))

export function widthsOf(table: PageNode): ColumnWidths | null {
  if (!hasWidths(table)) return null
  const map = TableMap.get(table)
  return sharesOf(
    Array.from({ length: map.width }, (_, column) => {
      for (let row = 0; row < map.height; row += 1) {
        const at = map.map[row * map.width + column] ?? 0
        const width = (table.nodeAt(at)?.attrs.colwidth as number[] | null)?.[column - map.colCount(at)]
        if (width) return width
      }
      return null
    })
  )
}

export function setWidths(tr: Transaction, at: number, widths: ColumnWidths | null): Transaction {
  const table = tableIn(tr.doc, at)
  if (!table) return tr
  const map = TableMap.get(table)
  for (const cell of new Set(map.map)) {
    const { left, right } = map.findCell(cell)
    tr.setNodeAttribute(at + 1 + cell, 'colwidth', widths?.slice(left, right) ?? null)
  }
  return tr
}

export function alignColumn(tr: Transaction, at: number, column: number, align: string): Transaction {
  const table = tableIn(tr.doc, at)
  if (!table) return tr
  const map = TableMap.get(table)
  for (const cell of map.cellsInRect({ left: column, right: column + 1, top: 0, bottom: map.height })) tr.setNodeAttribute(at + 1 + cell, 'align', align === 'left' ? null : align)
  return tr
}

const caretInCell = (tr: Transaction, cell: number): Transaction => tr.setSelection(TextSelection.near(tr.doc.resolve(cell + 1))).scrollIntoView()

export function insertRow(tr: Transaction, at: number, row: number): Transaction {
  const table = tableIn(tr.doc, at)
  if (!table) return tr
  addRow(tr, rectOf(table, at), row)
  const grown = tr.doc.nodeAt(at) as PageNode
  const map = TableMap.get(grown)
  const model = row === 0 ? map.width : 0
  for (let column = 0; column < map.width; column += 1) {
    const align: unknown = grown.nodeAt(map.map[model + column] ?? 0)?.attrs.align
    if (align) tr.setNodeAttribute(at + 1 + (map.map[row * map.width + column] ?? 0), 'align', align)
  }
  return caretInCell(tr, at + 1 + (map.map[row * map.width] ?? 0))
}

export function insertColumn(tr: Transaction, at: number, column: number): Transaction {
  const table = tableIn(tr.doc, at)
  if (!table) return tr
  addColumn(tr, rectOf(table, at), column)
  return caretInCell(tr, at + 1 + (TableMap.get(tr.doc.nodeAt(at) as PageNode).map[column] ?? 0))
}

const swapped = (nodes: readonly PageNode[], at: number, other: number): PageNode[] =>
  nodes.map((node, index) => (index === at ? nodes[other] : index === other ? nodes[at] : undefined) ?? node)

const cellIn = (doc: PageNode, table: number, row: number, column: number): number => {
  const { map, width } = TableMap.get(doc.nodeAt(table) as PageNode)
  return table + 1 + (map[row * width + column] ?? 0)
}

export function moveInTable(tr: Transaction, { table: at, cell, row, column }: CellPlace, by: { readonly rows?: 1 | -1; readonly columns?: 1 | -1 }): Transaction {
  const table = tableIn(tr.doc, at)
  const [toRow, toColumn] = [row + (by.rows ?? 0), column + (by.columns ?? 0)]
  if (!table?.maybeChild(toRow)?.maybeChild(toColumn)) return tr
  const caret = tr.selection.head - cell
  const rows = swapped(table.children, row, toRow).map((cells) => cells.copy(Fragment.from(swapped(cells.children, column, toColumn))))
  tr.replaceWith(at + 1, at + table.nodeSize - 1, rows)
  return tr.setSelection(TextSelection.near(tr.doc.resolve(cellIn(tr.doc, at, toRow, toColumn) + caret))).scrollIntoView()
}

export function changeTable({ view }: Editor, act: (tr: Transaction) => Transaction): void {
  const tr = act(view.state.tr)
  if (tr.docChanged) view.dispatch(closeHistory(tr))
  view.focus()
}

export function appendToTable(editor: Editor, at: number, what: 'row' | 'column'): void {
  const table = tableIn(editor.state.doc, at)
  if (!table) return
  const { width, height } = TableMap.get(table)
  changeTable(editor, (tr) => (what === 'row' ? insertRow(tr, at, height) : insertColumn(tr, at, width)))
}

export function stepCell(editor: Editor, by: 1 | -1): boolean {
  const { state, view } = editor
  if (!isInTable(state)) return false
  const stepped = goToNextCell(by)(state, (tr) => view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.selection.to))))
  if (stepped || by === -1) return stepped
  const place = cellAt(state)
  if (place) appendToTable(editor, place.table, 'row')
  return place !== null
}

export function breakLineInCell(editor: Editor): boolean {
  if (!isInTable(editor.state)) return false
  if (editor.state.selection instanceof CellSelection) {
    editor.view.dispatch(caretInCell(editor.state.tr, editor.state.selection.$headCell.pos))
    return true
  }
  return editor.commands.setHardBreak()
}
