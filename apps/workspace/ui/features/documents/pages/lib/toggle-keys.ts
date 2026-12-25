import type { Editor } from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { isToggleOpen } from './open-toggles'

/** Enter in the title of a toggle: a line above it from the very start, a line in it when it stands open, a line below it when it is closed. */
export function leaveTitle({ editor }: { editor: Editor }): boolean {
  const { state } = editor
  const { $from, empty } = state.selection
  const paragraph = state.schema.nodes.paragraph
  if (!empty || !paragraph || $from.parent.type.name !== 'toggleSummary') return false
  const { tr } = state
  const lineAt = (at: number): Transaction => {
    const rest = $from.parent.content.cut($from.parentOffset)
    tr.insert(at, paragraph.create(null, rest)).delete($from.pos, $from.end())
    return tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(at, -1) + 1))
  }
  if ($from.parentOffset === 0 && $from.parent.content.size > 0) tr.insert($from.before(-1), paragraph.create())
  else if (isToggleOpen(state, $from.before(-1))) {
    const first = $from.after()
    const next = state.doc.resolve(first).nodeAfter
    const isFree = $from.parentOffset === $from.parent.content.size && next?.type === paragraph && next.content.size === 0
    if (isFree) tr.setSelection(TextSelection.create(tr.doc, first + 1))
    else lineAt(first)
  } else lineAt($from.after(-1))
  editor.view.dispatch(tr.scrollIntoView())
  return true
}
