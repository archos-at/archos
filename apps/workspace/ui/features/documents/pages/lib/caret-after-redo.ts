import { Extension } from '@tiptap/core'
import { isHistoryTransaction, redoDepth } from '@tiptap/pm/history'
import { Plugin, PluginKey, type SelectionBookmark } from '@tiptap/pm/state'
import { placesChanged } from './page-history'

const KEY = new PluginKey<readonly SelectionBookmark[]>('caretAfterRedo')

/** Redo puts the caret back where the change had left it, not behind everything the change touched. */
export const CaretAfterRedo = Extension.create({
  name: 'caretAfterRedo',
  addProseMirrorPlugins: () => [
    new Plugin<readonly SelectionBookmark[]>({
      key: KEY,
      state: {
        init: () => [],
        apply: (tr, carets) => (tr.getMeta(KEY) as readonly SelectionBookmark[] | undefined) ?? (tr.docChanged && !isHistoryTransaction(tr) ? [] : carets),
      },
      appendTransaction: (transactions, before, after) => {
        const step = transactions.find(isHistoryTransaction)
        const undone = step ? redoDepth(after) - redoDepth(before) : 0
        if (!step || undone === 0) return null
        const carets = KEY.getState(before) ?? []
        if (undone > 0) return after.tr.setMeta(KEY, [...carets, before.selection.getBookmark()])
        const tr = after.tr.setMeta(KEY, carets.slice(0, -1))
        const caret = carets.at(-1)?.resolve(tr.doc)
        const isThere = caret && placesChanged(step).some(({ from, to }) => from <= caret.from && caret.to <= to)
        return isThere ? tr.setSelection(caret) : tr
      },
    }),
  ],
})
