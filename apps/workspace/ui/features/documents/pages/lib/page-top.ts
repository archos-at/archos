import { Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { carryTitleRest } from './title-rest'

export type CaretBeside = 'before' | 'after'

export function writeAtStart(view: EditorView, carried: string, caret: CaretBeside = 'before'): void {
  const { state } = view
  const tr = closeHistory(state.tr)
  const wrote = carried.trim() !== ''
  if (wrote) carryTitleRest(tr.insert(0, state.schema.node('paragraph', null, state.schema.text(carried))), carried)
  const place = wrote && caret === 'after' ? TextSelection.create(tr.doc, 1 + carried.length) : Selection.atStart(tr.doc)
  view.dispatch(tr.setSelection(place).scrollIntoView())
  view.focus()
}

const PLAIN_LINE_DEPTH = 1

function withoutFirstLine(view: EditorView): void {
  const { doc, tr } = view.state
  const first = doc.firstChild
  if (first && first.content.size === 0 && doc.childCount > 1) view.dispatch(closeHistory(tr.delete(0, first.nodeSize)))
}

/** Up, left and Backspace lead from the start of the text to the title above it; an empty first line goes with Backspace. */
export function leavesTop(view: EditorView, { key, shiftKey, altKey, metaKey, ctrlKey }: KeyboardEvent): boolean {
  const { selection, doc } = view.state
  const isAlone = selection instanceof TextSelection && selection.empty && selection.$from.sameParent(Selection.atStart(doc).$from)
  if (!isAlone || shiftKey || altKey || metaKey || ctrlKey) return false
  const { $from } = selection
  if (key === 'ArrowUp') return view.endOfTextblock('up')
  if ($from.parentOffset > 0) return false
  if (key === 'ArrowLeft') return true
  if (key !== 'Backspace' || $from.depth > PLAIN_LINE_DEPTH || $from.parent.type.name !== 'paragraph') return false
  withoutFirstLine(view)
  return true
}
