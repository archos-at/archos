import type { Editor } from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { BlockSelection } from './block-selection'
import { historyStepOf, stepHistory } from './page-history'

const writeAt = (editor: Editor, tr: Transaction, at: number): void => {
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).scrollIntoView())
  editor.view.focus()
}

function withLineAt(editor: Editor, at: number): Transaction {
  const paragraph = editor.schema.nodes.paragraph?.create()
  return paragraph ? editor.state.tr.insert(at, paragraph) : editor.state.tr
}

/** Goes on writing in a line of its own right below the block. */
export function writeBelow(editor: Editor, at: number): void {
  const { doc } = editor.state
  const below = at + (doc.nodeAt(at)?.nodeSize ?? 0)
  const next = doc.resolve(below).nodeAfter
  const isFree = next?.type.name === 'paragraph' && next.content.size === 0
  writeAt(editor, isFree ? editor.state.tr : withLineAt(editor, below), below + 1)
}

/** Back in the text from a field inside a block, behind that block. */
export function returnBelow(editor: Editor, at: number): void {
  const { doc, tr } = editor.state
  const below = at + (doc.nodeAt(at)?.nodeSize ?? 0)
  const next = doc.resolve(below).nodeAfter
  if (next?.isTextblock) return writeAt(editor, tr, below + 1)
  if (below === doc.content.size) return writeAt(editor, withLineAt(editor, below), below + 1)
  editor.view.dispatch(tr.setSelection(BlockSelection.at(doc, at, below)))
  editor.view.focus()
}

/** The page’s undo and redo, asked for in a field that stands inside a block. */
export function stepsThroughHistory(editor: Editor, event: Parameters<typeof historyStepOf>[0] & Pick<Event, 'preventDefault'>): boolean {
  const by = historyStepOf(event)
  if (!by) return false
  event.preventDefault()
  stepHistory(editor, by)
  return true
}
