import { Extension } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { changesBetween, type BlockChange } from './page-merge'

export type ShownChange = { readonly kind: 'new'; readonly from: number; readonly to: number } | { readonly kind: 'gone'; readonly at: number; readonly text: string }

const KEY = new PluginKey<DecorationSet>('pageChangedBlocks')

const goneElement = (text: string) => (): HTMLElement => {
  const element = document.createElement('del')
  element.className = 'page-block-gone'
  element.textContent = text
  return element
}

function decorationsOf(page: PageNode, changes: readonly ShownChange[]): DecorationSet {
  return DecorationSet.create(
    page,
    changes.map((change) =>
      change.kind === 'gone'
        ? Decoration.widget(change.at, goneElement(change.text), { side: -1, ignoreSelection: true })
        : Decoration.node(change.from, change.to, { class: 'page-block-new' })
    )
  )
}

const LISTS: ReadonlySet<string> = new Set(['bulletList', 'orderedList', 'taskList'])

const wordsOf = (node: PageNode): string => node.textBetween(0, node.content.size, '\n', ' ')

const partsOf = (parent: PageNode): string[] => parent.children.map((child) => JSON.stringify(child.toJSON()))

function changesInside(before: PageNode, now: PageNode, start: number, compared: readonly BlockChange[]): ShownChange[] {
  const starts: number[] = []
  now.forEach((_, offset) => starts.push(start + offset))
  const placeOf = (index: number): number => starts[index] ?? start + now.content.size
  const goneAt = (at: number): PageNode[] => compared.flatMap((change) => (change.kind === 'gone' && change.at === at ? [before.child(change.block)] : []))
  const reworked = new Map<number, PageNode>()
  for (const change of compared) {
    if (change.kind !== 'new') continue
    const node = now.maybeChild(change.at)
    const [old, ...others] = goneAt(change.at)
    if (node && old && others.length === 0 && LISTS.has(node.type.name) && old.type === node.type) reworked.set(change.at, old)
  }
  return compared.flatMap((change): ShownChange[] => {
    const old = reworked.get(change.at)
    const from = placeOf(change.at)
    if (change.kind === 'gone') return old ? [] : [{ kind: 'gone', at: from, text: wordsOf(before.child(change.block)) }]
    const node = now.maybeChild(change.at)
    if (!node) return []
    if (old) return changesInside(old, node, from + 1, changesBetween(partsOf(old), partsOf(node)))
    return [{ kind: 'new', from, to: from + node.nodeSize }]
  })
}

export const changesOfPage = (before: PageNode, now: PageNode, compared: readonly BlockChange[]): ShownChange[] => changesInside(before, now, 0, compared)

export const showChanges = (state: EditorState, changes: readonly ShownChange[]): Transaction => state.tr.setMeta(KEY, changes).setMeta('addToHistory', false)

export const ChangedBlocks = Extension.create({
  name: 'pageChangedBlocks',
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key: KEY,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, shown) => {
          const changes = tr.getMeta(KEY) as readonly ShownChange[] | undefined
          return changes ? decorationsOf(tr.doc, changes) : shown.map(tr.mapping, tr.doc)
        },
      },
      props: { decorations: (state) => KEY.getState(state) },
    }),
  ],
})
