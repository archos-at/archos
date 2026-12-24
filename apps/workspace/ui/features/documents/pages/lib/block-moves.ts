import type { Editor, JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PageNode, type NodeType, type Schema } from '@tiptap/pm/model'
import { Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceAroundStep } from '@tiptap/pm/transform'
import { BlockSelection, blocksOf, isList, selectedRun, type BlockRun } from './block-selection'
import { offerMenu } from './offered-menu'
import { isToggle, openToggle } from './open-toggles'
import { isAlready, turnBlockInto, type TurnInto } from './turn-into'

export interface DropPlace {
  readonly at: number
  readonly side: 'above' | 'below' | 'left' | 'right' | 'inside'
}

const MOST_COLUMNS = 4
const ITEM_OF: Record<string, string> = { bulletList: 'listItem', orderedList: 'listItem', taskList: 'taskItem' }
export const isItem = (node: PageNode): boolean => node.type.name === 'listItem' || node.type.name === 'taskItem'
const typeIn = (schema: Schema, name: string): NodeType => {
  const type = schema.nodes[name]
  if (!type) throw new Error(`The page schema has no ${name}`)
  return type
}
const emptyLine = (schema: Schema): PageNode => typeIn(schema, 'paragraph').create()

function asItemOf(list: PageNode, node: PageNode): PageNode | null {
  const type = typeIn(node.type.schema, ITEM_OF[list.type.name] ?? 'listItem')
  if (node.type === type) return node
  return isItem(node) ? type.create(null, node.content) : null
}

function standingAlone(nodes: readonly PageNode[], from: PageNode): Fragment {
  if (!nodes.some(isItem)) return Fragment.from([...nodes])
  return Fragment.from(from.type.create(from.attrs, [...nodes]))
}

export function insertRun(tr: Transaction, goal: number, nodes: readonly PageNode[], from: PageNode): BlockRun | null {
  let at = goal
  let $at = tr.doc.resolve(at)
  if (isList($at.parent)) {
    const list = $at.parent
    const items = nodes.map((node) => asItemOf(list, node)).filter((node) => node !== null)
    if (items.length === nodes.length) {
      tr.insert(at, items)
      return { from: at, to: at + Fragment.from(items).size }
    }
    if ($at.nodeBefore && $at.nodeAfter) {
      tr.split(at)
      at += 1
    } else at = $at.nodeBefore ? $at.after() : $at.before()
    $at = tr.doc.resolve(at)
  }
  const content = standingAlone(nodes, from)
  if (!$at.parent.canReplace($at.index(), $at.index(), content)) return null
  tr.insert(at, content)
  return { from: at, to: at + content.size }
}

function insertBeside(tr: Transaction, at: number, side: 'left' | 'right', nodes: readonly PageNode[], from: PageNode): BlockRun | null {
  const $at = tr.doc.resolve(at)
  const target = $at.nodeAfter
  const { schema } = tr.doc.type
  const [columns, column] = [typeIn(schema, 'columns'), typeIn(schema, 'column')]
  const content = standingAlone(nodes, from)
  if (!target || !column.validContent(content) || target.type === columns) return null
  if ($at.parent.type === column) {
    if ($at.node(-1).childCount >= MOST_COLUMNS) return null
    const edge = side === 'left' ? $at.before() : $at.after()
    tr.insert(edge, column.create(null, content))
    return { from: edge + 1, to: edge + 1 + content.size }
  }
  if ($at.depth > 0) return null
  const added = column.create(null, content)
  const pair = side === 'left' ? [added, column.create()] : [column.create(), added]
  const gap = side === 'left' ? added.nodeSize + 2 : 2
  const end = at + target.nodeSize
  tr.step(new ReplaceAroundStep(at, end, at, end, new Slice(Fragment.from(columns.create(null, pair)), 0, 0), gap))
  const start = side === 'left' ? at + 2 : at + 4 + target.nodeSize
  return { from: start, to: start + content.size }
}

export function removeColumn(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at)
  const columns = $at.parent
  const column = $at.nodeAfter
  if (!column) return
  if (columns.childCount > 2) {
    tr.delete(at, at + column.nodeSize)
    return
  }
  const kept = $at.index() === 0 ? { at: at + column.nodeSize, node: columns.child(1) } : { at: $at.before() + 1, node: columns.child(0) }
  tr.step(new ReplaceAroundStep($at.before(), $at.after(), kept.at + 1, kept.at + kept.node.nodeSize - 1, Slice.empty, 0))
}

function removeRun(tr: Transaction, { from, to }: BlockRun): void {
  const $from = tr.doc.resolve(from)
  const holder = $from.parent
  const title = holder.firstChild?.type.name === 'toggleSummary' ? holder.firstChild.nodeSize : 0
  if (holder.content.size - title > to - from) {
    tr.delete(from, to)
    if (isListSeam(tr.doc, from)) tr.join(from)
  } else if (isList(holder)) removeRun(tr, { from: $from.before(), to: $from.after() })
  else if (holder.type.name === 'column') removeColumn(tr, $from.before())
  else tr.replaceWith(from, to, emptyLine(tr.doc.type.schema))
}

function insertInside(tr: Transaction, at: number, nodes: readonly PageNode[], from: PageNode): BlockRun | null {
  const target = tr.doc.nodeAt(at)
  const last = target?.lastChild
  if (!target || !last) return null
  const end = at + target.nodeSize - 1
  const placed = insertRun(tr, end, nodes, from)
  const isWaiting = isToggle(target) && target.childCount === 2 && last.type.name === 'paragraph' && last.content.size === 0
  if (!placed || !isWaiting) return placed
  tr.delete(end - last.nodeSize, end)
  return { from: placed.from - last.nodeSize, to: placed.to - last.nodeSize }
}

const goalOf = (at: number, target: PageNode, side: DropPlace['side']): number => (side === 'above' ? at : side === 'inside' ? at + target.nodeSize - 1 : at + target.nodeSize)

export function placeRun(tr: Transaction, run: BlockRun, { at, side }: DropPlace): BlockRun | null {
  const target = tr.doc.nodeAt(at)
  if (!target || (at >= run.from && at < run.to)) return null
  const beside = side === 'left' || side === 'right'
  const goal = goalOf(at, target, side)
  const same = beside ? run.from >= at && run.to <= at + target.nodeSize : goal >= run.from && goal <= run.to
  if (same) return null
  const nodes = blocksOf(tr.doc, run)
  const from = tr.doc.resolve(run.from).parent
  const start = tr.steps.length
  const placed = beside ? insertBeside(tr, at, side, nodes, from) : side === 'inside' ? insertInside(tr, at, nodes, from) : insertRun(tr, goal, nodes, from)
  if (!placed) return null
  const since = tr.mapping.slice(start)
  const removing = tr.steps.length
  removeRun(tr, { from: since.map(run.from, 1), to: since.map(run.to, -1) })
  const after = tr.mapping.slice(removing)
  return joinLists(tr, { from: after.map(placed.from, 1), to: after.map(placed.to, -1) })
}

const itemsWithin = (doc: PageNode, run: BlockRun): BlockRun => {
  const only = doc.nodeAt(run.from)
  return only && isList(only) && only.nodeSize === run.to - run.from ? { from: run.from + 1, to: run.to - 1 } : run
}

const isListSeam = (doc: PageNode, at: number): boolean => {
  const { nodeBefore, nodeAfter } = doc.resolve(at)
  return nodeBefore !== null && nodeAfter !== null && isList(nodeBefore) && nodeBefore.sameMarkup(nodeAfter)
}

function joinLists(tr: Transaction, run: BlockRun): BlockRun {
  const items = itemsWithin(tr.doc, run)
  if (isListSeam(tr.doc, run.to)) tr.join(run.to)
  if (!isListSeam(tr.doc, run.from)) return items
  tr.join(run.from)
  return { from: items.from - 2, to: items.to - 2 }
}

function placeNextDoor(doc: PageNode, run: BlockRun, by: -1 | 1): DropPlace | null {
  const side = by === -1 ? 'above' : 'below'
  let $edge = doc.resolve(by === -1 ? run.from : run.to)
  for (;;) {
    const neighbour = by === -1 ? $edge.nodeBefore : $edge.nodeAfter
    if (neighbour && neighbour.type.name !== 'toggleSummary' && !isItem($edge.parent)) return { at: by === -1 ? $edge.pos - neighbour.nodeSize : $edge.pos, side }
    if ($edge.depth === 0 || $edge.parent.type.name === 'column') return null
    if (!isList($edge.parent)) return { at: $edge.before(), side }
    $edge = doc.resolve(by === -1 ? $edge.before() : $edge.after())
  }
}

function change(editor: Editor, act: (tr: Transaction) => boolean): boolean {
  const { tr } = editor.state
  if (!act(tr)) return false
  editor.view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

const isWhole = (editor: Editor): boolean => editor.state.selection instanceof BlockSelection
export const selectRun = (tr: Transaction, run: BlockRun): void => {
  const { from, to } = itemsWithin(tr.doc, run)
  tr.setSelection(BlockSelection.at(tr.doc, from, to))
}

export function selectBlocks(editor: Editor, run: BlockRun): void {
  const { tr } = editor.state
  selectRun(tr, run)
  editor.view.dispatch(tr)
}

export const dropRun = (editor: Editor, run: BlockRun, place: DropPlace): boolean =>
  change(editor, (tr) => {
    const placed = placeRun(tr, run, place)
    if (!placed) return false
    selectRun(tr, placed)
    if (place.side === 'inside' && isToggle(editor.state.doc.nodeAt(place.at))) openToggle(tr, tr.mapping.map(place.at, 1))
    return true
  })

export const mayDrop = (editor: Editor, run: BlockRun, place: DropPlace): boolean => placeRun(editor.state.tr, run, place) !== null

/** All there is of a callout moves with its callout, which would stay behind empty. */
function withItsFrame(doc: PageNode, run: BlockRun): BlockRun {
  const $from = doc.resolve(run.from)
  return $from.parent.type.name === 'callout' && $from.parent.content.size === run.to - run.from ? { from: $from.before(), to: $from.after() } : run
}

export function mayMove({ doc, tr }: Pick<EditorState, 'doc' | 'tr'>, chosen: BlockRun, by: -1 | 1): boolean {
  const run = withItsFrame(doc, chosen)
  const place = placeNextDoor(doc, run, by)
  return place !== null && placeRun(tr, run, place) !== null
}

export function moveRun(editor: Editor, chosen: BlockRun, by: -1 | 1): boolean {
  const run = withItsFrame(editor.state.doc, chosen)
  const place = placeNextDoor(editor.state.doc, run, by)
  const { selection } = editor.state
  return (
    place !== null &&
    change(editor, (tr) => {
      const placed = placeRun(tr, run, place)
      if (!placed) return false
      if (isWhole(editor)) selectRun(tr, placed)
      else {
        const shift = placed.from - run.from
        const [anchor, head] = [selection.anchor + shift, selection.head + shift]
        tr.setSelection(selection instanceof TextSelection ? TextSelection.between(tr.doc.resolve(anchor), tr.doc.resolve(head)) : Selection.near(tr.doc.resolve(anchor)))
      }
      return true
    })
  )
}

export const duplicateRun = (editor: Editor, run: BlockRun): boolean =>
  change(editor, (tr) => {
    tr.insert(run.to, blocksOf(tr.doc, run))
    const copy = { from: run.to, to: run.to + run.to - run.from }
    if (isWhole(editor)) selectRun(tr, copy)
    else tr.setSelection(Selection.near(tr.doc.resolve(copy.from + 1)))
    return true
  })

export const deleteRun = (editor: Editor, run: BlockRun): boolean =>
  change(editor, (tr) => {
    removeRun(tr, run)
    const at = Math.min(tr.mapping.map(run.from, -1), tr.doc.content.size)
    tr.setSelection(Selection.near(tr.doc.resolve(at), -1))
    return true
  })

export function joinedLists(nodes: readonly PageNode[]): PageNode[] {
  const joined: PageNode[] = []
  for (const node of nodes) {
    const last = joined.at(-1)
    if (last && isList(node) && last.sameMarkup(node)) joined[joined.length - 1] = last.copy(last.content.append(node.content))
    else joined.push(node)
  }
  return joined
}

const linesIn = (doc: PageNode, { from, to }: BlockRun): number[] => {
  const lines: number[] = []
  doc.nodesBetween(from, to, (node, at) => {
    if (node.isTextblock && at >= from) lines.push(at + 1)
    return !node.isTextblock
  })
  return lines
}

export function turnIn(tr: Transaction, run: BlockRun, target: TurnInto, keepsWhole = false): boolean {
  const { schema } = tr.doc.type
  const $at = tr.doc.resolve(run.from)
  const holder = $at.parent
  const blocks = blocksOf(tr.doc, run)
  if (blocks.every((node) => isAlready(node.toJSON() as JSONContent, target, holder.type.name))) return false
  const nodes = joinedLists(blocks.flatMap((node) => turnBlockInto(node.toJSON() as JSONContent, target).map((block) => schema.nodeFromJSON(block))))
  const linesBefore = linesIn(tr.doc, run)
  const ends = [tr.selection.$from, tr.selection.$to].map(($end) => ({ line: linesBefore.indexOf($end.start()), offset: $end.parentOffset }))
  let from = run.from
  if (isList(holder)) {
    const before = holder.content.cut(0, $at.parentOffset)
    const after = holder.content.cut($at.parentOffset + run.to - run.from)
    const parts = joinedLists([...(before.size ? [holder.copy(before)] : []), ...nodes, ...(after.size ? [holder.copy(after)] : [])])
    const outer = $at.before()
    if (!$at.node(-1).canReplace($at.index(-1), $at.index(-1) + 1, Fragment.from(parts))) return false
    tr.replaceWith(outer, $at.after(), parts)
    const first = parts[0]
    const merged = before.size > 0 && first !== undefined && first.content.size > before.size
    from = before.size === 0 ? outer : merged ? run.from : outer + before.size + 2
  } else {
    if (!holder.canReplace($at.index(), $at.index() + blocks.length, Fragment.from(nodes))) return false
    tr.replaceWith(run.from, run.to, nodes)
  }
  const size = Fragment.from(nodes).size
  const placed = { from, to: Math.min(from + size, tr.doc.content.size) }
  const linesAfter = linesIn(tr.doc, placed)
  const [start, end] = ends.map(({ line, offset }) => {
    const at = linesAfter[Math.max(line, 0)]
    return at === undefined ? undefined : at + Math.min(offset, tr.doc.resolve(at).parent.content.size)
  })
  if (keepsWhole) selectRun(tr, placed)
  else if (start === undefined) tr.setSelection(Selection.near(tr.doc.resolve(placed.from)))
  else tr.setSelection(TextSelection.create(tr.doc, start, end))
  return true
}

export const turnRun = (editor: Editor, run: BlockRun, target: TurnInto): boolean => change(editor, (tr) => turnIn(tr, run, target, isWhole(editor)))

export const onSelectedRun =
  (act: (editor: Editor, run: BlockRun) => boolean) =>
  (editor: Editor): boolean => {
    const run = selectedRun(editor.state)
    return run !== null && act(editor, run)
  }

/** A line of its own right below the blocks, in the list they stand in where they are entries of one; answers where its words start. */
export function lineBelow(tr: Transaction, { from, to }: BlockRun): number {
  const { schema } = tr.doc.type
  const $from = tr.doc.resolve(from)
  const line = emptyLine(schema)
  const isInList = isList($from.parent)
  tr.insert(to, isInList ? typeIn(schema, ITEM_OF[$from.parent.type.name] ?? 'listItem').create(null, line) : line)
  return to + (isInList ? 2 : 1)
}

export function addLineBelow(editor: Editor, at: number): void {
  const { tr } = editor.state
  const node = tr.doc.nodeAt(at)
  if (!node) return
  const isFree = node.type.name === 'paragraph' && node.content.size === 0
  editor.view.focus()
  offerMenu(editor, tr, { at: isFree ? at + 1 : lineBelow(tr, { from: at, to: at + node.nodeSize }), sign: '/', isLineAdded: !isFree })
}

/** Offers everything that can be named or linked, right behind the caret. */
export function offerLinks(editor: Editor): void {
  const { doc, selection, tr } = editor.state
  const run = selection instanceof TextSelection ? null : selectedRun({ doc, selection })
  const at = run ? lineBelow(tr, run) : selection.to
  const { nodeBefore } = tr.doc.resolve(at)
  editor.view.focus()
  offerMenu(editor, tr, { at, sign: nodeBefore && !/\s$/.test(nodeBefore.text ?? '') ? ' @' : '@', isLineAdded: run !== null })
}
