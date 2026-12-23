import { Extension } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'

export interface TitleRestMoves {
  readonly onReturned: (rest: string) => void
  readonly onTakenAgain: (rest: string) => void
}

interface TitleRest {
  readonly text: string
  readonly from: number
  readonly isInText: boolean
}

const key = new PluginKey<TitleRest | null>('pageTitleRest')

export const carryTitleRest = (tr: Transaction, text: string): Transaction => tr.setMeta(key, { text, from: 0, isInText: true } satisfies TitleRest)

function followed(rest: TitleRest, tr: Transaction): TitleRest | null {
  const isUndoOrRedo = isHistoryTransaction(tr)
  if (rest.isInText) {
    const { pos, deletedAcross } = tr.mapping.mapResult(rest.from + 1)
    if (!deletedAcross) return { ...rest, from: pos - 1 }
    return isUndoOrRedo ? { ...rest, from: tr.mapping.map(rest.from, -1), isInText: false } : null
  }
  const from = tr.mapping.map(rest.from, -1)
  const isBack = isUndoOrRedo && tr.doc.nodeAt(from)?.textContent.startsWith(rest.text) === true
  return isBack ? { ...rest, from, isInText: true } : { ...rest, from }
}

/** Follows the words Enter took out of the title: undo hands them back to it, redo takes them again. */
export const TitleRestInText = Extension.create<TitleRestMoves>({
  name: 'titleRestInText',
  addOptions: () => ({ onReturned: () => undefined, onTakenAgain: () => undefined }),
  addProseMirrorPlugins() {
    const { onReturned, onTakenAgain } = this.options
    return [
      new Plugin<TitleRest | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, rest) => (tr.getMeta(key) as TitleRest | undefined) ?? (rest && tr.docChanged ? followed(rest, tr) : rest),
        },
        view: () => ({
          update: ({ state }, before) => {
            const was = key.getState(before)
            const is = key.getState(state)
            if (!was || !is || was.text !== is.text || was.isInText === is.isInText) return
            if (is.isInText) onTakenAgain(is.text)
            else onReturned(is.text)
          },
        }),
      }),
    ]
  },
})
