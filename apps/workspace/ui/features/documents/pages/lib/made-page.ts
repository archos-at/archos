import type { Editor, JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { replaceLineWith, type InsertAs } from './page-blocks'

export interface HeldPlace {
  readonly now: () => number
  readonly letGo: () => void
}

/** Where a page still being made will stand in the text: it goes along with what is written meanwhile. */
export function holdPlace(editor: Editor, at: number): HeldPlace {
  let place = at
  const follow = ({ transaction }: { transaction: Transaction }): void => void (place = transaction.mapping.map(place, -1))
  editor.on('transaction', follow)
  return { now: () => Math.min(place, editor.state.doc.content.size), letGo: () => void editor.off('transaction', follow) }
}

/** Puts the page where it was asked for. Whoever has written on stays where they write. */
export function putMadePage(editor: Editor, at: number, attrs: { readonly href: string; readonly label: string }, as: InsertAs): void {
  const element: JSONContent = { type: as === 'card' ? 'pageCard' : 'documentLink', attrs }
  const { schema, state } = editor
  const node = schema.nodeFromJSON(element)
  if (as !== 'card') {
    editor.view.dispatch(closeHistory(state.tr).insert(at, [node, schema.text(' ')]))
    return
  }
  const { selection } = state
  const tr = closeHistory(state.tr).setSelection(TextSelection.near(state.doc.resolve(at)))
  replaceLineWith(tr, [node], 'after')
  if (selection.from !== at) tr.setSelection(selection.map(tr.doc, tr.mapping))
  editor.view.dispatch(tr)
}
