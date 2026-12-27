import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'

interface OfferedMenu {
  readonly at: number
  readonly sign: string
  readonly behind: string
  readonly isLineAdded: boolean
  readonly time: number
}

const KEY = new PluginKey<OfferedMenu | null>('offeredMenu')

const textFrom = ({ doc }: Pick<Transaction, 'doc'>, at: number): string => {
  const $at = doc.resolve(at)
  return $at.parent.isTextblock ? $at.parent.textBetween($at.parentOffset, $at.parent.content.size, undefined, '\uFFFC') : ''
}

const isUntouched = (tr: Pick<Transaction, 'doc'>, { at, sign, behind }: OfferedMenu): boolean => textFrom(tr, at) === sign + behind

/** Writes the sign that opens a menu, as a button does it: it is no word of the page until a person writes on. */
export function offerMenu({ view }: Editor, tr: Transaction, { at, sign, isLineAdded = false }: { readonly at: number; readonly sign: string; readonly isLineAdded?: boolean }): void {
  const behind = textFrom(tr, at)
  tr.insertText(sign, at)
  const offered: OfferedMenu = { at, sign, behind, isLineAdded, time: tr.time }
  view.dispatch(closeHistory(tr.setSelection(TextSelection.create(tr.doc, at + sign.length)).setMeta(KEY, offered)).scrollIntoView())
}

function withoutLine(tr: Transaction, at: number): Transaction {
  const $line = tr.doc.resolve(at)
  let depth = $line.depth
  while (depth > 1 && $line.node(depth - 1).childCount === 1) depth -= 1
  return $line.node(depth - 1).childCount > 1 ? tr.delete($line.before(depth), $line.after(depth)) : tr
}

/** The sign of the menu a button has opened, while nobody has written on. */
export const offeredSign = ({ state }: Editor): string | null => KEY.getState(state)?.sign.trim() ?? null

/** The menu closed: a sign nobody has written on goes with it. */
export function withdrawMenu({ view }: Editor): void {
  const offered = KEY.getState(view.state)
  if (!offered) return
  const { at, sign, isLineAdded, time } = offered
  const { selection, tr } = view.state
  const isLeft = !selection.$from.sameParent(tr.doc.resolve(at))
  tr.delete(at, at + sign.length)
  view.dispatch((isLineAdded && isLeft ? withoutLine(tr, at) : tr).setTime(time))
}

export const OfferedMenus = Extension.create({
  name: 'offeredMenus',
  addProseMirrorPlugins: () => [
    new Plugin<OfferedMenu | null>({
      key: KEY,
      state: {
        init: () => null,
        apply: (tr, offered) => {
          const made = tr.getMeta(KEY) as OfferedMenu | undefined
          if (made || !offered || !tr.docChanged) return made ?? offered
          const { pos, deletedAfter } = tr.mapping.mapResult(offered.at, 1)
          const moved = { ...offered, at: pos }
          return !deletedAfter && isUntouched(tr, moved) ? moved : null
        },
      },
    }),
  ],
})
