import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { joinAbove, joinBelow } from './line-joins'
import { caretOf, isLineOfItem } from './line-places'
import { isToggleOpen, setToggleOpen } from './open-toggles'

type Act = (tr: Transaction, $caret: ResolvedPos) => boolean

function atCaret(editor: Editor, act: Act): boolean {
  const { state, view } = editor
  const $caret = caretOf(state)
  if (!$caret) return false
  const { tr } = state
  if (!act(tr, $caret)) return false
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

const linesOf = (code: PageNode): PageNode[] => {
  const { schema } = code.type
  return code.textContent.split('\n').map((line) => schema.node('paragraph', null, line === '' ? [] : [schema.text(line)]))
}

const isStartOfQuote = ($caret: ResolvedPos): boolean => $caret.depth > 1 && $caret.node(-1).type.name === 'blockquote' && $caret.index(-1) === 0

function asPlainText(tr: Transaction, $caret: ResolvedPos): boolean {
  if ($caret.parentOffset > 0) return false
  const line = $caret.parent
  const caretAt = (at: number): true => {
    tr.setSelection(TextSelection.create(tr.doc, at))
    return true
  }
  if (line.type.name === 'heading') {
    tr.setBlockType($caret.pos, $caret.pos, tr.doc.type.schema.nodes.paragraph)
    return caretAt($caret.pos)
  }
  if (line.type.name === 'codeBlock') {
    tr.replaceWith($caret.before(), $caret.after(), linesOf(line))
    return caretAt($caret.pos)
  }
  if (!isStartOfQuote($caret)) return false
  tr.replaceWith($caret.before(-1), $caret.after(-1), $caret.node(-1).content)
  return caretAt($caret.pos - 1)
}

const intoLineAbove: Act = (tr, $caret) => $caret.parentOffset === 0 && $caret.parent.type.name === 'paragraph' && !isLineOfItem($caret) && joinAbove(tr, $caret)

/** What a shortcut has just made is taken back first; otherwise Backspace does what is asked of it here. */
const back = (act: Act) => ({ editor }: { editor: Editor }): boolean => {
  const { state } = editor
  const $caret = caretOf(state)
  return $caret !== null && act(state.tr, $caret) && (editor.commands.undoInputRule() || atCaret(editor, act))
}

const takeLineBelow = ({ editor }: { editor: Editor }): boolean => atCaret(editor, (tr, $caret) => $caret.parentOffset === $caret.parent.content.size && joinBelow(tr, $caret))

function tasksIn({ doc, selection: { $from, from, to } }: EditorState): number[] {
  const tasks: number[] = []
  doc.nodesBetween(from, to, (node, at) => {
    if (node.type.name === 'taskItem' && at + 1 + (node.firstChild?.nodeSize ?? 0) > from) tasks.push(at)
    return !node.isTextblock
  })
  if (tasks.length > 0 || $from.depth < 2 || $from.node(-1).type.name !== 'taskItem') return tasks
  return [$from.before(-1)]
}

function tickOrFold({ editor }: { editor: Editor }): boolean {
  const { state, view } = editor
  const { $from } = state.selection
  if ($from.parent.type.name === 'toggleSummary') {
    const at = $from.before(-1)
    setToggleOpen(editor, at, !isToggleOpen(state, at))
    return true
  }
  const tasks = tasksIn(state)
  if (tasks.length === 0) return false
  const { tr } = state
  const isDone = tasks.every((at) => tr.doc.nodeAt(at)?.attrs.checked === true)
  for (const at of tasks) tr.setNodeAttribute(at, 'checked', !isDone)
  view.dispatch(closeHistory(tr))
  return true
}

/** Backspace before a heading, a quote or code first makes plain text of it, whatever stands above. */
export const PlainTextFirst = Extension.create({
  name: 'plainTextFirst',
  priority: 1050,
  addKeyboardShortcuts: () => ({ Backspace: back(asPlainText), 'Mod-Enter': tickOrFold }),
})

export const LineJoins = Extension.create({
  name: 'lineJoins',
  priority: 900,
  addKeyboardShortcuts: () => ({ Backspace: back(intoLineAbove), Delete: takeLineBelow }),
})
