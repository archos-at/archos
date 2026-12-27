import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { followed, type TextFromTitle } from './title-rest'

export interface StarterMoves {
  readonly onStarted: (title: string) => void
  readonly onTakenBack: () => void
}

interface Started {
  readonly title: string
  readonly text: TextFromTitle
}

const key = new PluginKey<Started | null>('pageStarterInText')

export const carryStarter = (tr: Transaction, title: string): Transaction =>
  tr.setMeta(key, { title, text: { text: tr.doc.firstChild?.textContent ?? '', from: 0, isInText: true } } satisfies Started)

/** A starter gives the page its text and its title: undo takes back both, redo gives both again. */
export const StarterInText = Extension.create<StarterMoves>({
  name: 'starterInText',
  addOptions: () => ({ onStarted: () => undefined, onTakenBack: () => undefined }),
  addProseMirrorPlugins() {
    const { onStarted, onTakenBack } = this.options
    return [
      new Plugin<Started | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, started) => {
            const carried = tr.getMeta(key) as Started | undefined
            if (carried || !started || !tr.docChanged) return carried ?? started
            const text = followed(started.text, tr)
            return text && { ...started, text }
          },
        },
        view: () => ({
          update: ({ state }, before) => {
            const was = key.getState(before)
            const is = key.getState(state)
            if (!is || was === is) return
            const isNew = was?.title !== is.title
            if (is.text.isInText && (isNew || !was?.text.isInText)) onStarted(is.title)
            else if (!is.text.isInText && was?.text.isInText) onTakenBack()
          },
        }),
      }),
    ]
  },
})
