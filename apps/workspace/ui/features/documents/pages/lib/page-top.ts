import { Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export type CaretBeside = 'before' | 'after'

export function writeAtStart(view: EditorView, carried: string, caret: CaretBeside = 'before'): void {
  const { state } = view
  const { tr } = state
  const wrote = carried.trim() !== ''
  if (wrote) tr.insert(0, state.schema.node('paragraph', null, state.schema.text(carried)))
  const place = wrote && caret === 'after' ? TextSelection.create(tr.doc, 1 + carried.length) : Selection.atStart(tr.doc)
  view.dispatch(tr.setSelection(place).scrollIntoView())
  view.focus()
}

export function isAtTop(view: EditorView): boolean {
  const { selection, doc } = view.state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  return selection.$from.sameParent(Selection.atStart(doc).$from) && view.endOfTextblock('up')
}
