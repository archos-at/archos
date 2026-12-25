import { Extension } from '@tiptap/core'
import { diffArrays } from 'diff'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type ShownChange = { readonly kind: 'new'; readonly from: number; readonly to: number } | { readonly kind: 'gone'; readonly at: number; readonly text: string }

export type BlockChange = { readonly kind: 'new'; readonly at: number } | { readonly kind: 'gone'; readonly at: number; readonly block: number }

export function changesBetween(before: readonly string[], now: readonly string[]): BlockChange[] {
  const changes: { gone: BlockChange[]; added: BlockChange[] }[] = []
  let [inBefore, inNow, start] = [0, 0, 0]
  for (const { added, removed, count } of diffArrays([...before], [...now])) {
    if (!added && !removed) {
      inBefore += count
      inNow += count
      start = inNow
      changes.push({ gone: [], added: [] })
      continue
    }
    const open = changes[changes.length - 1] ?? changes[changes.push({ gone: [], added: [] }) - 1]
    for (let step = 0; step < count; step += 1) {
      if (removed) open?.gone.push({ kind: 'gone', at: start, block: inBefore + step })
      else open?.added.push({ kind: 'new', at: inNow + step })
    }
    if (removed) inBefore += count
    else inNow += count
  }
  return changes.flatMap(({ gone, added }) => [...gone, ...added])
}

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

/** Brings the first marked passage into view, unless it is already. */
export function revealFirstChange(page: HTMLElement): void {
  const first = page.querySelector('.page-block-new, .page-block-gone')
  if (!first) return
  const { top, bottom } = first.getBoundingClientRect()
  if (bottom < 0 || top > window.innerHeight) first.scrollIntoView({ block: 'center' })
}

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
