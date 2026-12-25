import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, TextSelection, type EditorState, type SelectionBookmark } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'

export interface BlockRun {
  readonly from: number
  readonly to: number
}

const LISTS = ['bulletList', 'orderedList', 'taskList']
const HOLDERS = ['doc', 'column', 'callout', 'toggle', ...LISTS]

export const isList = (node: PageNode): boolean => LISTS.includes(node.type.name)
export const holdsBlocks = (node: PageNode): boolean => HOLDERS.includes(node.type.name)

export class BlockSelection extends Selection {
  static at(doc: PageNode, anchor: number, head: number): Selection {
    const size = doc.content.size
    const $anchor = doc.resolve(Math.min(anchor, size))
    const $head = doc.resolve(Math.min(head, size))
    const whole = $anchor.pos !== $head.pos && $anchor.sameParent($head) && holdsBlocks($anchor.parent)
    return whole ? new BlockSelection($anchor, $head) : Selection.near($head)
  }

  map(doc: PageNode, mapping: Mappable): Selection {
    const forward = this.head >= this.anchor
    return BlockSelection.at(doc, mapping.map(this.anchor, forward ? 1 : -1), mapping.map(this.head, forward ? -1 : 1))
  }

  eq(other: Selection): boolean {
    return other instanceof BlockSelection && other.anchor === this.anchor && other.head === this.head
  }

  toJSON(): { type: string; anchor: number; head: number } {
    return { type: 'blocks', anchor: this.anchor, head: this.head }
  }

  static fromJSON(doc: PageNode, { anchor, head }: { anchor: number; head: number }): Selection {
    return BlockSelection.at(doc, anchor, head)
  }

  getBookmark(): SelectionBookmark {
    return bookmarkOf(this.anchor, this.head)
  }
}
BlockSelection.prototype.visible = false
Selection.jsonID('blocks', BlockSelection)

const bookmarkOf = (anchor: number, head: number): SelectionBookmark => ({
  map: (mapping) => bookmarkOf(mapping.map(anchor), mapping.map(head)),
  resolve: (doc) => BlockSelection.at(doc, anchor, head),
})

export function runBetween(doc: PageNode, one: number, other: number): BlockRun | null {
  const $from = doc.resolve(Math.min(one, other))
  const $to = doc.resolve(Math.max(one, other))
  for (let depth = $from.sharedDepth($to.pos); depth >= 0; depth -= 1) {
    if (!holdsBlocks($from.node(depth))) continue
    const from = $from.depth > depth ? $from.before(depth + 1) : $from.pos
    const to = $to.depth > depth ? $to.after(depth + 1) : $to.pos
    if (from < to && doc.nodeAt(from)?.type.name !== 'toggleSummary') return { from, to }
  }
  return null
}

const blockAt = ($at: ResolvedPos): BlockRun | null => ($at.nodeAfter?.isBlock && holdsBlocks($at.parent) ? { from: $at.pos, to: $at.pos + $at.nodeAfter.nodeSize } : null)

export function selectedRun({ doc, selection }: Pick<EditorState, 'doc' | 'selection'>): BlockRun | null {
  if (selection instanceof BlockSelection) return { from: selection.from, to: selection.to }
  if (selection instanceof NodeSelection && selection.node.isBlock) return blockAt(selection.$from) ?? runBetween(doc, selection.from, selection.from)
  return runBetween(doc, selection.from, selection.to) ?? blockAt(selection.$from)
}

/** The blocks that are chosen as a whole, however they were: none while the caret or a stretch of words is. */
export function wholeBlocks({ doc, selection }: Pick<EditorState, 'doc' | 'selection'>): BlockRun | null {
  const isWhole = selection instanceof BlockSelection || (selection instanceof NodeSelection && selection.node.isBlock)
  return isWhole ? selectedRun({ doc, selection }) : null
}

export const blocksOf = (doc: PageNode, { from, to }: BlockRun): readonly PageNode[] => {
  const $from = doc.resolve(from)
  return $from.parent.content.cut($from.parentOffset, $from.parentOffset + to - from).content
}

export function blocksInOrder(doc: PageNode): BlockRun[] {
  const order: BlockRun[] = []
  doc.descendants((node, at, parent) => {
    const name = node.type.name
    if (!node.isBlock || name === 'toggleSummary') return false
    if (parent && holdsBlocks(parent) && !isList(node) && name !== 'columns' && name !== 'column') order.push({ from: at, to: at + node.nodeSize })
    return holdsBlocks(node) || ['columns', 'listItem', 'taskItem'].includes(name)
  })
  return order
}

export function caretIn(doc: PageNode, { from, to }: BlockRun, edge: 'start' | 'end'): Selection {
  const found = edge === 'end' ? TextSelection.findFrom(doc.resolve(to), -1, true) : TextSelection.findFrom(doc.resolve(from), 1, true)
  if (found && found.from >= from && found.to <= to) return found
  const node = doc.nodeAt(from)
  return node && NodeSelection.isSelectable(node) ? NodeSelection.create(doc, from) : Selection.near(doc.resolve(from))
}
