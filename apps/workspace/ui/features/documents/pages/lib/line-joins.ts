import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { Fragment } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { joinedLists } from './block-moves'
import { isList } from './block-selection'
import { isItem, isLineOfItem } from './line-places'

const FRAMES = ['blockquote', 'callout']

const isPassed = (node: PageNode): boolean => isList(node) || isItem(node) || FRAMES.includes(node.type.name)
const isCode = (node: PageNode): boolean => node.type.spec.code === true

/** The line right below in reading order, where nothing but lists, quotes and callouts lies between. */
function lineBelow($line: ResolvedPos): ResolvedPos | null {
  let depth = $line.depth - 1
  while ($line.index(depth) === $line.node(depth).childCount - 1) {
    if (depth === 0 || !isPassed($line.node(depth))) return null
    depth -= 1
  }
  let at = $line.after(depth + 1)
  let node = $line.doc.nodeAt(at)
  while (node && isPassed(node)) {
    at += 1
    node = node.firstChild
  }
  return node?.isTextblock && node.type.name !== 'toggleSummary' ? $line.doc.resolve(at + 1) : null
}

function lineAbove($line: ResolvedPos): ResolvedPos | null {
  let depth = $line.depth - 1
  while ($line.index(depth) === 0) {
    if (depth === 0 || !isPassed($line.node(depth))) return null
    depth -= 1
  }
  let at = $line.before(depth + 1)
  let node = $line.doc.resolve(at).nodeBefore
  while (node && isPassed(node)) {
    at -= 1
    node = node.lastChild
  }
  return node?.isTextblock ? $line.doc.resolve(at - 1) : null
}

function removeBlock(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at)
  const node = $at.nodeAfter
  if (!node) return
  const [index, holder] = [$at.index(), $at.parent]
  if (holder.canReplace(index, index + 1)) tr.delete(at, at + node.nodeSize)
  else if (holder.childCount === 1 && isPassed(holder)) removeBlock(tr, $at.before())
  else tr.replaceWith(at, at + node.nodeSize, tr.doc.type.schema.node('paragraph'))
}

const childrenOf = (item: PageNode | null): PageNode[] => item?.children.slice(1) ?? []

/** The list ends above the blocks and goes on below them; what stood inside the item follows them. */
export function putInPlaceOfItem(tr: Transaction, at: number, blocks: readonly PageNode[]): number {
  const $at = tr.doc.resolve(at)
  const list = $at.parent
  const before = list.content.cut(0, $at.parentOffset)
  const after = list.content.cut($at.parentOffset + ($at.nodeAfter?.nodeSize ?? 0))
  const above = before.size > 0 ? [list.copy(before)] : []
  const below = after.size > 0 ? [list.copy(after)] : []
  tr.replaceWith($at.before(), $at.after(), joinedLists([...above, ...blocks, ...childrenOf($at.nodeAfter), ...below]))
  return $at.before() + (above[0]?.nodeSize ?? 0)
}

function takeItemAway(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at)
  const children = childrenOf($at.nodeAfter)
  if (children.length === 0) removeBlock(tr, at)
  else if ($at.index() === 0) putInPlaceOfItem(tr, at, [])
  else tr.delete(at, at + ($at.nodeAfter?.nodeSize ?? 0)).insert(at - 1, children)
}

function takeLineAway(tr: Transaction, $line: ResolvedPos, words: number): void {
  if (words < $line.parent.content.size) tr.delete($line.start(), $line.start() + words + 1)
  else if (isLineOfItem($line)) takeItemAway(tr, $line.before(-1))
  else removeBlock(tr, $line.before())
}

const isOnlyText = (line: PageNode): boolean => line.children.every((node) => node.isText)

function firstWordsOf(line: PageNode): Fragment {
  const end = isCode(line) ? line.textContent.indexOf('\n') : -1
  return end < 0 ? line.content : line.content.cut(0, end)
}

function isEmptyLineBetween($line: ResolvedPos): boolean {
  const index = $line.index(-1)
  return $line.parent.type.name === 'paragraph' && $line.parent.content.size === 0 && !isLineOfItem($line) && $line.node(-1).canReplace(index, index + 1)
}

function join(tr: Transaction, $above: ResolvedPos, $below: ResolvedPos): boolean {
  if (isEmptyLineBetween($above)) {
    tr.delete($above.before(), $above.after())
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map($below.start())))
    return true
  }
  const [above, below] = [$above.parent, $below.parent]
  if (isCode(above) && !isOnlyText(below)) return false
  const words = firstWordsOf(below)
  const text = below.textBetween(0, words.size)
  const taken = isCode(above) ? Fragment.from(text === '' ? [] : [tr.doc.type.schema.text(text)]) : words
  takeLineAway(tr, $below, words.size)
  tr.insert($above.end(), taken)
  tr.setSelection(TextSelection.create(tr.doc, $above.end()))
  return true
}

/** The words of the next line come up into this one; what stood below them stays where it was. */
export function joinBelow(tr: Transaction, $line: ResolvedPos): boolean {
  const $below = lineBelow($line)
  return $below !== null && join(tr, $line, $below)
}

export function joinAbove(tr: Transaction, $line: ResolvedPos): boolean {
  const $above = lineAbove($line)
  return $above !== null && join(tr, $above, $line)
}
