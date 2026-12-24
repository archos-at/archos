import type { Editor } from '@tiptap/core'
import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { removeColumn } from './block-moves'
import { BlockSelection, caretIn, holdsBlocks, type BlockRun } from './block-selection'
import { isToggle, isToggleOpen } from './open-toggles'

const ENTERED = ['table', 'columns']
const LINES_OF_TITLES = ['paragraph', 'heading']

const isChosenWhole = (node: PageNode): boolean => node.isAtom || node.type.name === 'officeBlock'
const isEntered = (node: PageNode): boolean => ENTERED.includes(node.type.name)
const isEmptyLine = ($at: ResolvedPos): boolean => $at.parent.content.size === 0
const isClosedToggle = (state: EditorState, at: number): boolean => isToggle(state.doc.nodeAt(at)) && !isToggleOpen(state, at)

function caretAlone({ selection }: EditorState): ResolvedPos | null {
  return selection instanceof TextSelection && selection.empty && selection.$from.depth > 0 ? selection.$from : null
}

function choose(tr: Transaction, { from, to }: BlockRun): Transaction {
  const $from = tr.doc.resolve(from)
  return tr.setSelection(holdsBlocks($from.parent) ? BlockSelection.at(tr.doc, from, to) : NodeSelection.create(tr.doc, from))
}

const go = (editor: Editor, tr: Transaction): true => {
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

function takeLineAway(tr: Transaction, $line: ResolvedPos): boolean {
  const index = $line.index(-1)
  if (!isEmptyLine($line) || !$line.node(-1).canReplace(index, index + 1)) return false
  tr.delete($line.before(), $line.after())
  return true
}

function joinTitle(tr: Transaction, title: number, $line: ResolvedPos): Transaction {
  const words = $line.parent.content
  const isInTitle = $line.parent.type.name === 'toggleSummary'
  const isJoined = LINES_OF_TITLES.includes($line.parent.type.name) && !isInTitle
  if (isJoined) tr.delete($line.before(), $line.after()).insert(title, words)
  return tr.setSelection(TextSelection.create(tr.doc, title))
}

/** Backspace at the start of a line below a block that is no text: into it, or the block chosen, never the block gone. */
export function backAcross({ editor }: { editor: Editor }): boolean {
  const { state } = editor
  const $line = caretAlone(state)
  if (!$line || $line.parentOffset > 0) return false
  const { tr } = state
  const holder = $line.node(-1)
  const index = $line.index(-1)
  if (index === 0) return holder.type.name === 'column' && backInColumn(editor, $line)
  const above = holder.child(index - 1)
  const to = $line.before()
  const from = to - above.nodeSize
  if (isClosedToggle(state, from)) return go(editor, joinTitle(tr, from + (above.firstChild?.nodeSize ?? 2), $line))
  if (!isEntered(above) && !isChosenWhole(above)) return false
  takeLineAway(tr, $line)
  return go(editor, isEntered(above) ? tr.setSelection(caretIn(tr.doc, { from, to }, 'end')) : choose(tr, { from, to }))
}

/** The caret goes back into a table or a column the way it came out of it. */
export function leftAcross({ editor }: { editor: Editor }): boolean {
  const $line = caretAlone(editor.state)
  const above = $line && $line.parentOffset === 0 ? editor.state.doc.resolve($line.before()).nodeBefore : null
  if (!$line || !above || !isEntered(above)) return false
  const to = $line.before()
  return go(editor, editor.state.tr.setSelection(caretIn(editor.state.doc, { from: to - above.nodeSize, to }, 'end')))
}

function backInColumn(editor: Editor, $line: ResolvedPos): true {
  const { tr } = editor.state
  const column = $line.node(-1)
  const at = $line.before(-1)
  const isFirst = $line.index(-2) === 0
  if (isEmptyLine($line) && column.childCount === 1) {
    removeColumn(tr, at)
    return go(editor, tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(at, -1)), isFirst ? 1 : -1)))
  }
  if (isEmptyLine($line) && takeLineAway(tr, $line)) return go(editor, tr.setSelection(Selection.near(tr.doc.resolve($line.before()), 1)))
  if (isFirst) return true
  const $before = tr.doc.resolve(at)
  return go(editor, tr.setSelection(caretIn(tr.doc, { from: at - ($before.nodeBefore?.nodeSize ?? 0), to: at }, 'end')))
}

function blockBelow(state: EditorState, $line: ResolvedPos): { readonly at: number; readonly node: PageNode } | null {
  const isTitleOfClosed = $line.parent.type.name === 'toggleSummary' && !isToggleOpen(state, $line.before(-1))
  let $edge = state.doc.resolve(isTitleOfClosed ? $line.after(-1) : $line.after())
  while (!$edge.nodeAfter && $edge.depth > 0 && !$edge.parent.type.spec.isolating) $edge = state.doc.resolve($edge.after())
  return $edge.nodeAfter && { at: $edge.pos, node: $edge.nodeAfter }
}

/** Delete at the end of a line above such a block: the same the other way round. */
export function deleteAcross({ editor }: { editor: Editor }): boolean {
  const { state } = editor
  const $line = caretAlone(state)
  if (!$line || $line.parentOffset < $line.parent.content.size) return false
  const { tr } = state
  const isTitleOfClosed = $line.parent.type.name === 'toggleSummary' && !isToggleOpen(state, $line.before(-1))
  const below = blockBelow(state, $line)
  if (!below) return isTitleOfClosed
  if (isTitleOfClosed && LINES_OF_TITLES.includes(below.node.type.name)) return go(editor, joinTitle(tr, $line.pos, state.doc.resolve(below.at + 1)))
  const isBeside = isEntered(below.node) || isToggle(below.node)
  if (!isBeside && !isChosenWhole(below.node) && !isTitleOfClosed) return false
  takeLineAway(tr, $line)
  const run = { from: tr.mapping.map(below.at, 1), to: tr.mapping.map(below.at + below.node.nodeSize, -1) }
  return go(editor, isChosenWhole(below.node) ? choose(tr, run) : tr.setSelection(caretIn(tr.doc, run, 'start')))
}
