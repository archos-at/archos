import { Extension, type Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

const INDENT = '  '
const INDENTED = /^(?:\t| {1,2})/

/** Moves the lines of code that are selected in or out; the caret alone writes the indent where it stands. */
export function indentCode(editor: Editor, by: -1 | 1): boolean {
  const { schema, selection, tr } = editor.state
  const { $from, $to } = selection
  if (!$from.parent.type.spec.code || !$from.sameParent($to)) return false
  const start = $from.start()
  const lines = $from.parent.textContent.split('\n')
  if (selection.empty && by === 1) tr.insert(selection.from, schema.text(INDENT))
  else {
    let at = 0
    for (const line of lines) {
      const isChosen = at + line.length >= $from.parentOffset && (at < $to.parentOffset || (selection.empty && at === $to.parentOffset))
      const place = tr.mapping.map(start + at)
      if (isChosen && by === 1 && line !== '') tr.insert(place, schema.text(INDENT))
      const indent = by === -1 && isChosen ? INDENTED.exec(line)?.[0].length : 0
      if (indent) tr.delete(place, place + indent)
      at += line.length + 1
    }
  }
  if (tr.docChanged) editor.view.dispatch(tr.scrollIntoView())
  return true
}

/** Tab belongs to the text while the caret is in it; Escape chooses the block, and Tab then leaves the page. */
export const TabInText = Extension.create({
  name: 'tabInText',
  priority: 1,
  addKeyboardShortcuts: () => {
    const stay = ({ editor }: { editor: Editor }): boolean => editor.state.selection instanceof TextSelection
    return { Tab: stay, 'Shift-Tab': stay }
  },
})
