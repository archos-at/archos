import { Extension } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { isList } from './block-selection'
import { isFromOthers } from './edit-origin'

const areOfOneKind = (one: PageNode | null | undefined, other: PageNode): boolean => one?.type === other.type && isList(other) && one.attrs.type === other.attrs.type

function seamsIn(doc: PageNode): number[] {
  const seams: number[] = []
  doc.descendants((node, at, parent, index) => {
    if (index > 0 && areOfOneKind(parent?.child(index - 1), node)) seams.push(at)
    return !node.isTextblock
  })
  return seams
}

/** Two lists of one kind that writing brings together become one, so that numbers count on. Two that already stood so are left alone. */
export const NeighbourLists = Extension.create({
  name: 'neighbourLists',
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: (transactions, before, after) => {
        const isWriting = transactions.some(({ docChanged }) => docChanged) && !transactions.some((tr) => isHistoryTransaction(tr) || isFromOthers(tr))
        const seams = isWriting ? seamsIn(after.doc) : []
        if (seams.length === 0) return null
        const mapping = new Mapping(transactions.flatMap((tr) => tr.mapping.maps))
        const stood = new Set(seamsIn(before.doc).flatMap((at) => [mapping.map(at, -1), mapping.map(at, 1)]))
        const fresh = seams.filter((at) => !stood.has(at))
        if (fresh.length === 0) return null
        const { tr } = after
        for (const at of fresh.reverse()) tr.join(at)
        return tr
      },
    }),
  ],
})
