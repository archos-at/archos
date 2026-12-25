import { Fragment, type Node as PageNode, type Slice } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { insertRun, selectRun } from './block-moves'
import { wholeBlocks } from './block-selection'
import { isItem } from './line-places'

const isBlockOfPage = (node: PageNode): boolean => isItem(node) || (node.type.spec.group ?? '').split(' ').includes('block')

/** The blocks that were copied, without what stood around them, and the list that entries came out of. */
function copiedBlocks({ content, openStart, openEnd }: Slice, page: PageNode): { readonly nodes: readonly PageNode[]; readonly from: PageNode } {
  let [inner, from] = [content, page]
  for (let open = Math.min(openStart, openEnd); open > 0 && inner.childCount === 1; open -= 1) {
    const outer = inner.firstChild
    if (!outer || outer.childCount === 0 || !outer.children.every(isBlockOfPage)) break
    ;[inner, from] = [outer.content, outer]
  }
  return { nodes: inner.content, from }
}

function asBlocks(nodes: readonly PageNode[], { type: { schema } }: PageNode): PageNode[] {
  if (nodes.every((node) => node.isInline)) return [schema.node('paragraph', null, Fragment.from([...nodes]))]
  return nodes.map((node) => (node.type.name === 'toggleSummary' ? schema.node('paragraph', null, node.content) : node)).filter(isBlockOfPage)
}

/** With whole blocks chosen a paste goes below them and is chosen itself, so nothing on the page is replaced. */
export function pastedBelow(state: EditorState, slice: Slice): Transaction | null {
  const run = wholeBlocks(state)
  if (!run || slice.size === 0) return null
  const { tr } = state
  const { nodes, from } = copiedBlocks(slice, state.doc)
  const blocks = asBlocks(nodes, state.doc)
  const placed = blocks.length > 0 ? insertRun(tr, run.to, blocks, from) : null
  if (placed) selectRun(tr, placed)
  return placed && tr
}
