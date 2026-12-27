import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PageNode, type Schema } from '@tiptap/pm/model'
import { Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap, __clipCells as clipCells, __insertCells as insertCells, isInTable } from '@tiptap/pm/tables'
import { inOneCell } from './cell-lines'
import { blockPlace } from './page-uploads'
import { pastedBelow } from './paste-below'
import { plainTable } from './table-shape'

const LISTS: ReadonlySet<string> = new Set(['bulletList', 'orderedList', 'taskList'])

const isEmptyLine = (node: PageNode): boolean => node.type.name === 'paragraph' && node.content.size === 0
const isBesideTable = (node: PageNode): boolean => node.type.name === 'image' || isEmptyLine(node)

function onlyTable({ content }: Slice): PageNode | null {
  const { table, tableRow } = content.firstChild?.type.schema.nodes ?? {}
  if (content.childCount > 0 && content.content.every(({ type }) => type === tableRow)) return table?.create(null, content) ?? null
  const [found, ...others] = content.content.filter((node) => !isBesideTable(node))
  return found?.type === table && others.length === 0 ? (found ?? null) : null
}

const isOneCell = (table: PageNode): boolean => table.childCount === 1 && table.firstChild?.childCount === 1

const withoutWidths = (table: PageNode): Fragment[] => plainTable(table).children.map((row) => Fragment.from(row.children.map((cell) => cell.type.create({ ...cell.attrs, colwidth: null }, cell.content))))

const lineOf = (schema: Schema, words: Fragment): PageNode => schema.node('paragraph', null, words)

function overCells(state: EditorState, rows: Fragment[]): Transaction {
  const { selection } = state
  const [$from, $to] = selection instanceof CellSelection ? [selection.$anchorCell, selection.$headCell] : [cellAround(state), cellAround(state)]
  const start = $from.start(-1)
  const chosen = TableMap.get($from.node(-1)).rectBetween($from.pos - start, $to.pos - start)
  const width = rows[0]?.childCount ?? 0
  const area = clipCells({ width, height: rows.length, rows }, Math.max(width, chosen.right - chosen.left), Math.max(rows.length, chosen.bottom - chosen.top))
  let filled = state.tr
  insertCells(state, (tr) => (filled = tr), start, chosen, area)
  return filled
}

function cellAround({ doc, selection: { $from } }: EditorState) {
  const depth = Array.from({ length: $from.depth }, (_, at) => $from.depth - at).find((at) => $from.node(at).type.spec.tableRole === 'row') ?? 0
  return doc.resolve($from.before(depth + 1))
}

function intoTable(state: EditorState, slice: Slice): Transaction {
  const { schema, selection } = state
  const table = onlyTable(slice)
  const { words, pictures } = inOneCell(slice.content, schema)
  const place = selection.$to.pos
  const tr =
    table && !isOneCell(table)
      ? overCells(state, withoutWidths(table))
      : selection instanceof CellSelection
        ? overCells(state, [Fragment.from(schema.node('tableCell', null, lineOf(schema, words)))])
        : state.tr.replaceSelection(new Slice(Fragment.from(lineOf(schema, words)), 1, 1))
  if (pictures.length > 0) tr.insert(blockPlace(tr.doc, tr.mapping.map(place, -1), 'below'), pictures)
  return tr
}

const goesOnAsText = (node: PageNode | null | undefined): boolean => node?.type.name === 'paragraph'
const endsInWords = (node: PageNode | null | undefined): boolean => node?.isTextblock === true || LISTS.has(node?.type.name ?? '')

function withoutEmptyLineAt(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at)
  if ($at.parent.isTextblock && $at.parent.content.size === 0 && tr.doc.childCount > 1) tr.deleteRange($at.before(), $at.after())
}

function endOfInserted({ mapping }: Transaction): number | null {
  let end: number | null = null
  mapping.maps.at(-1)?.forEach((_from, _to, _start, newEnd) => (end ??= newEnd))
  return end
}

function asItemsOf(list: PageNode, pastedList: PageNode): PageNode[] | null {
  if (!LISTS.has(pastedList.type.name) || (pastedList.type.name === 'taskList' && list.type !== pastedList.type)) return null
  const item = list.firstChild?.type
  return item ? pastedList.children.map((child) => item.create(child.type === item ? child.attrs : null, child.content)) : null
}

function intoList(state: EditorState, { content }: Slice): Transaction | null {
  const { $from, $to } = state.selection
  const list = $from.depth > 2 ? $from.node(-2) : null
  const isFirstLine = list !== null && LISTS.has(list.type.name) && $from.index(-1) === 0 && $from.sameParent($to)
  const items = isFirstLine && content.childCount === 1 && content.firstChild ? asItemsOf(list, content.firstChild) : null
  if (!items) return null
  const tr = state.tr.deleteSelection()
  const $caret = tr.selection.$from
  const [item, before] = [$caret.node(-1), $caret.before(-1)]
  const isAlone = item.childCount === 1 && $caret.parent.content.size === 0
  const isWithin = $caret.parentOffset > 0 && $caret.parentOffset < $caret.parent.content.size
  if (isWithin) tr.split($caret.pos, 2)
  const at = isWithin ? $caret.pos + 2 : $caret.parentOffset === 0 ? before : before + item.nodeSize
  if (isAlone) tr.replaceWith(before, before + item.nodeSize, items)
  else tr.insert(at, items)
  const end = (isAlone ? before : at) + Fragment.from(items).size
  return tr.setSelection(Selection.near(tr.doc.resolve(end - 1), -1))
}

function intoText(state: EditorState, slice: Slice): Transaction {
  const { content, openStart, openEnd } = slice
  const { $from, $to } = state.selection
  const [first, last] = [content.firstChild, content.lastChild]
  const [start, end] = [goesOnAsText(first) ? Math.min(openStart, 1) : 0, goesOnAsText(last) ? Math.min(openEnd, 1) : 0]
  const [isAtStart, isAtEnd] = [$from.parentOffset === 0, $to.parentOffset === $to.parent.content.size]
  const tr = state.tr.replaceSelection(new Slice(content, start, end))
  if (end === 0) {
    const $below = tr.doc.resolve(endOfInserted(tr) ?? tr.mapping.map($to.pos))
    const isLineBelow = $below.parent.isTextblock && $below.parentOffset === 0
    if (endsInWords(last)) tr.setSelection(Selection.near(isLineBelow ? tr.doc.resolve($below.before()) : $below, -1))
    if (isAtEnd && isLineBelow) withoutEmptyLineAt(tr, $below.pos)
  }
  if (isAtStart && start === 0) withoutEmptyLineAt(tr, tr.mapping.map($from.pos, -1))
  return tr
}

const isOneLine = ({ content }: Slice): boolean => content.childCount === 1 && (content.firstChild?.isTextblock === true || content.firstChild?.isInline === true)

function plainPaste(state: EditorState, slice: Slice): Transaction {
  const only = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1 ? slice.content.firstChild : null
  return only ? state.tr.replaceSelectionWith(only, false) : state.tr.replaceSelection(slice)
}

export function pasted(state: EditorState, slice: Slice): Transaction {
  const { schema, selection } = state
  const below = pastedBelow(state, slice)
  if (below) return closeHistory(below)
  const isInCell = isInTable(state) && (selection instanceof CellSelection || selection.$from.sameParent(selection.$to))
  if (isInCell) return closeHistory(intoTable(state, slice))
  const table = onlyTable(slice)
  const meant = table && isOneCell(table) ? new Slice(Fragment.from(lineOf(schema, inOneCell(slice.content, schema).words)), 1, 1) : slice
  return closeHistory(selection instanceof TextSelection && !isOneLine(meant) ? (intoList(state, meant) ?? intoText(state, meant)) : plainPaste(state, meant))
}
