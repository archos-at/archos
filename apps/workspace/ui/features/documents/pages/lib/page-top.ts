import { Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export function writeAtStart(view: EditorView, carried: string): void {
  const { state } = view
  const { tr } = state
  if (carried.trim() !== '') tr.insert(0, state.schema.node('paragraph', null, state.schema.text(carried)))
  view.dispatch(tr.setSelection(Selection.atStart(tr.doc)).scrollIntoView())
  view.focus()
}

export function isAtTop(view: EditorView): boolean {
  const { selection, doc } = view.state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  return selection.$from.sameParent(Selection.atStart(doc).$from) && view.endOfTextblock('up')
}
