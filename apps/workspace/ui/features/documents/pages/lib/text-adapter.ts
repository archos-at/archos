import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PageNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { TextEditorAdapter, TextRange } from '@/components/ui/trigger-menu'
import { isFromOthers } from './edit-origin'
import { offerMenu } from './offered-menu'

const ATOM = '\uFFFC'
const leafText = (node: PageNode): string => (node.type.name === 'hardBreak' ? '\n' : ATOM)

export function editOf({ before, doc }: Pick<Transaction, 'before' | 'doc'>): { range: TextRange; inserted: string } | null {
  const start = before.content.findDiffStart(doc.content)
  const ends = before.content.findDiffEnd(doc.content)
  if (start === null || !ends) return null
  const overlap = Math.max(start - Math.min(ends.a, ends.b), 0)
  const length = ends.b + overlap - start
  return { range: { start, end: ends.a + overlap }, inserted: doc.textBetween(start, start + length, '\n', leafText).padEnd(length, ATOM).slice(0, length) }
}

export function pageTextAdapter(editor: Editor): TextEditorAdapter {
  return {
    get element() {
      return editor.isDestroyed ? undefined : editor.view.dom
    },
    textBefore: (length) => {
      const { selection } = editor.state
      if (!(selection instanceof TextSelection)) return null
      const { $from } = selection
      const { parent, parentOffset } = $from
      if (parent.type.spec.code || $from.marks().some(({ type }) => type.name === 'code')) return null
      const from = Math.max(0, parentOffset - length)
      const text = parent.textBetween(from, parentOffset, undefined, leafText)
      const offset = $from.start() + from
      return length > parentOffset ? { text: `\n${text}`, offset: offset - 1 } : { text, offset }
    },
    selection: () => {
      const { selection } = editor.state
      return editor.isFocused && selection instanceof TextSelection ? { start: selection.from, end: selection.to } : null
    },
    rectAt: (offset) => {
      if (offset > editor.state.doc.content.size) return null
      const { left, top, bottom } = editor.view.coordsAtPos(offset)
      return { x: left, y: top, width: 0, height: bottom - top }
    },
    replace: ({ start, end }, content) => {
      const { view, state } = editor
      const text = typeof content === 'string' ? content : content.label
      if (!editor.isFocused) view.focus()
      if (start === end) offerMenu(editor, state.tr, { at: start, sign: text })
      else view.dispatch(closeHistory(state.tr.insertText(text, start, end)).scrollIntoView())
    },
    subscribe: (listener) => {
      const onTransaction = ({ transaction }: { transaction: Transaction }): void => {
        const edit = transaction.docChanged ? editOf(transaction) : null
        if (edit) listener({ type: 'input', ...edit, user: !isFromOthers(transaction) })
        else if (transaction.selectionSet) listener({ type: 'selection' })
      }
      const onFocusChange = (): void => listener({ type: 'selection' })
      editor.on('transaction', onTransaction)
      editor.on('focus', onFocusChange)
      editor.on('blur', onFocusChange)
      return () => {
        editor.off('transaction', onTransaction)
        editor.off('focus', onFocusChange)
        editor.off('blur', onFocusChange)
      }
    },
    composing: () => false,
  }
}
