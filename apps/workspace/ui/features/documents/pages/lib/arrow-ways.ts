import { Extension, type Editor } from '@tiptap/core'
import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { caretOf } from './line-places'

type Way = -1 | 1

const isClosed = (node: PageNode): boolean => node.type.name === 'officeBlock'

/** Where the line ends upwards or downwards: in a table that is the row, not the cell beside it. */
function edgeOf($caret: ResolvedPos, way: Way, isUpright: boolean): number {
  for (let depth = $caret.depth - 1; depth >= 0; depth -= 1) {
    const holder = $caret.node(depth)
    const isBeside = isUpright && holder.type.name === 'tableRow'
    if (!isBeside && $caret.index(depth) !== (way > 0 ? holder.childCount - 1 : 0)) return way > 0 ? $caret.after(depth + 1) : $caret.before(depth + 1)
  }
  return way > 0 ? $caret.doc.content.size : 0
}

/** Its words are hidden until the caret is in it, so the browser would step over it. */
function intoClosed(tr: Transaction, edge: number, way: Way): boolean {
  let at = edge
  let node = way > 0 ? tr.doc.resolve(at).nodeAfter : tr.doc.resolve(at).nodeBefore
  while (node && !node.isTextblock && !isClosed(node)) {
    at += way
    node = way > 0 ? node.firstChild : node.lastChild
  }
  const inside = node && isClosed(node) ? Selection.findFrom(tr.doc.resolve(at + way), way, true) : null
  if (!inside) return false
  tr.setSelection(inside)
  return true
}

function belowLastTable(tr: Transaction, $caret: ResolvedPos, edge: number): boolean {
  const { paragraph } = tr.doc.type.schema.nodes
  const depth = $caret.depth - 3
  if (!paragraph || edge < tr.doc.content.size || depth < 1 || $caret.node(depth).type.name !== 'table') return false
  const at = $caret.after(depth)
  tr.insert(at, paragraph.create()).setSelection(TextSelection.create(tr.doc, at + 1))
  return true
}

const go = (way: Way, isUpright: boolean) => ({ editor: { state, view } }: { editor: Editor }): boolean => {
  const $caret = caretOf(state)
  const isAtEnd = $caret !== null && (isUpright ? view.endOfTextblock(way > 0 ? 'down' : 'up') : $caret.parentOffset === (way > 0 ? $caret.parent.content.size : 0))
  if (!isAtEnd) return false
  const { tr } = state
  const edge = edgeOf($caret, way, isUpright)
  if (!intoClosed(tr, edge, way) && !(isUpright && way > 0 && belowLastTable(tr, $caret, edge))) return false
  view.dispatch(tr.scrollIntoView())
  return true
}

export const ArrowWays = Extension.create({
  name: 'arrowWays',
  priority: 1040,
  addKeyboardShortcuts: () => ({ ArrowDown: go(1, true), ArrowUp: go(-1, true), ArrowRight: go(1, false), ArrowLeft: go(-1, false) }),
})
