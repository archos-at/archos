import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const KEY = new PluginKey<boolean>('keptSelection')

/** The browser shows what is marked only where the focus is; a field or a menu that asks about the marked words takes it away. */
export function keepSelectionShown(editor: Editor, isKept: boolean): void {
  if (editor.isDestroyed || (KEY.getState(editor.state) ?? false) === isKept) return
  editor.view.dispatch(editor.state.tr.setMeta(KEY, isKept).setMeta('addToHistory', false))
}

export const KeptSelection = Extension.create({
  name: 'keptSelection',
  addProseMirrorPlugins: () => [
    new Plugin<boolean>({
      key: KEY,
      state: { init: () => false, apply: (tr, isKept) => (tr.getMeta(KEY) as boolean | undefined) ?? (isKept && !tr.getMeta('focus')) },
      props: {
        decorations: (state) => {
          const { from, to, empty } = state.selection
          return KEY.getState(state) && !empty ? DecorationSet.create(state.doc, [Decoration.inline(from, to, { class: 'page-selection' })]) : null
        },
      },
    }),
  ],
})
