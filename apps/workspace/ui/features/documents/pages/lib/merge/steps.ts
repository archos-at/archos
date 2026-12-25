import { Slice, type Node as PageNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { cutBefore, sizeOf, unitPairs, unitsOf, type Unit } from './line'
import { linesIn, matchOf, type Match } from './match'
import { placesOf, type Place } from './places'

const inside = (place: Place): number => place.at + 1

interface Stream {
  readonly units: readonly Unit[]
  readonly starts: readonly number[]
}

function streamOf(lines: readonly Place[]): Stream {
  const units: Unit[] = []
  const starts: number[] = []
  lines.forEach((line, index) => {
    if (index > 0) {
      units.push(cutBefore(line))
      starts.push(inside(line))
    }
    let at = inside(line)
    for (const unit of unitsOf(line.node)) {
      units.push(unit)
      starts.push(at)
      at += sizeOf(unit)
    }
  })
  return { units, starts }
}

function caretAfter(position: number, lines: readonly Place[], wanted: readonly Place[]): number {
  const [before, after] = [streamOf(lines), streamOf(wanted)]
  const pairs = unitPairs(before.units, after.units)
  const endOf = ({ units, starts }: Stream, at: number): number => (starts[at] ?? 0) + (units[at]?.cut ? 0 : sizeOf(units[at] as Unit))
  const start = inside(wanted[0] as Place)
  const behind = before.units.findLastIndex((unit, at) => (unit.cut ? (before.starts[at] as number) <= position : (before.starts[at] as number) < position))
  if (behind < 0) return start
  const pair = pairs.find(([at]) => at === behind)
  if (!pair) {
    const next = pairs.find(([at]) => at > behind)
    const isAtEnd = position === endOf(before, behind) && (next ? next[0] === behind + 1 : behind === before.units.length - 1)
    if (isAtEnd) return next ? (after.starts[next[1]] as number) : after.units.length > 0 ? endOf(after, after.units.length - 1) : start
    const previous = pairs.findLast(([at]) => at < behind)
    return previous ? endOf(after, previous[1]) : start
  }
  const [, at] = pair
  const unit = before.units[behind] as Unit
  const nextPaired = pairs.find(([other]) => other > behind)?.[1] ?? after.units.length
  const isBehindBlank = unit.key.trim() === '' && !unit.cut && position === endOf(before, behind)
  if (isBehindBlank && nextPaired > at + 1 && after.units[nextPaired - 1]?.key === unit.key) return endOf(after, nextPaired - 1)
  return (after.starts[at] as number) + (unit.cut ? 0 : position - (before.starts[behind] as number))
}

function caretIn(position: number, page: PageNode, before: Place, { nowOf, joined, tails }: Match): number | null {
  const $position = page.resolve(position)
  if (!$position.parent.isTextblock) return null
  const lines = linesIn(before)
  const line = lines.find(({ at }) => at === $position.before())
  if (!line) return null
  const first = joined.get(line) ?? line
  const now = nowOf.get(first)
  if (!now) return null
  return caretAfter(position, [first, ...lines.filter((other) => joined.get(other) === first)], [now, ...(tails.get(first) ?? [])])
}

class Rewriting {
  constructor(
    private readonly tr: Transaction,
    private readonly match: Match
  ) {}

  blocks(before: Place, after: Place): void {
    let last = -1
    const pairs = before.children.flatMap((child): [Place, Place][] => {
      const now = this.match.nowOf.get(child)
      if (!now || now.parent !== after || this.match.moved.has(child) || now.at <= last) return []
      last = now.at
      return [[child, now]]
    })
    if (before.node.type.name === 'columns' && (pairs.length !== before.children.length || pairs.length !== after.children.length)) return this.put(before, after)
    let [end, wantedEnd] = [inside(before) + before.node.content.size, after.node.content.size]
    for (const [child, now] of pairs.reverse()) {
      const childEnd = child.at + child.node.nodeSize
      const nowStart = now.at - inside(after)
      this.replace(childEnd, end, after.node, nowStart + now.node.nodeSize, wantedEnd)
      this.block(child, now)
      end = child.at
      wantedEnd = nowStart
    }
    this.replace(inside(before), end, after.node, 0, wantedEnd)
  }

  private block(before: Place, after: Place): void {
    if (before.node.eq(after.node)) return
    const [{ type }, { type: wanted, attrs, marks }] = [before.node, after.node]
    const canKeep = type === wanted || (type.isTextblock && wanted.isTextblock && !type.spec.code && !wanted.spec.code) || type.name.startsWith('tableHeader') || type.name.startsWith('tableCell')
    if (!canKeep) return this.put(before, after)
    if (type.isTextblock) this.line(before, after)
    else if (!type.isLeaf) this.blocks(before, after)
    if (!before.node.hasMarkup(wanted, attrs, marks)) this.tr.setNodeMarkup(before.at, wanted, attrs, marks)
  }

  private put(before: Place, after: Place): void {
    const at = after.at - inside(after.parent as Place)
    this.replace(before.at, before.at + before.node.nodeSize, (after.parent as Place).node, at, at + after.node.nodeSize)
  }

  private line(before: Place, after: Place): void {
    const [now, wanted] = [streamOf([before]), streamOf([after])]
    let [end, wantedEnd] = [inside(before) + before.node.content.size, after.node.content.size]
    for (const [a, b] of unitPairs(now.units, wanted.units).reverse()) {
      const [start, wantedStart] = [now.starts[a] as number, (wanted.starts[b] as number) - inside(after)]
      const size = sizeOf(now.units[a] as Unit)
      this.replace(start + size, end, after.node, wantedStart + size, wantedEnd)
      end = start
      wantedEnd = wantedStart
    }
    this.replace(inside(before), end, after.node, 0, wantedEnd)
    this.marks(inside(before), after.node)
  }

  private marks(start: number, wanted: PageNode): void {
    const line = this.tr.doc.resolve(start).parent
    line.forEach((part, offset) => {
      wanted.nodesBetween(offset, offset + part.nodeSize, (node, at) => {
        const [from, to] = [start + Math.max(offset, at), start + Math.min(offset + part.nodeSize, at + node.nodeSize)]
        if (from >= to) return
        for (const mark of part.marks) if (!mark.isInSet(node.marks)) this.tr.removeMark(from, to, mark)
        for (const mark of node.marks) if (!mark.isInSet(part.marks)) this.tr.addMark(from, to, mark)
      })
    })
  }

  private replace(from: number, to: number, wanted: PageNode, wantedFrom: number, wantedTo: number): void {
    if (from === to && wantedFrom === wantedTo) return
    this.tr.step(new ReplaceStep(from, to, new Slice(wanted.content.cut(wantedFrom, wantedTo), 0, 0)))
  }
}

export function changesTo(state: EditorState, wanted: PageNode): Transaction | null {
  const { doc, selection, storedMarks } = state
  if (doc.eq(wanted)) return null
  const [before, after] = [placesOf(doc), placesOf(wanted)]
  const match = matchOf(before, after)
  let { tr } = state
  try {
    new Rewriting(tr, match).blocks(before, after)
  } catch {
    tr = state.tr
  }
  if (!tr.doc.eq(wanted)) tr = state.tr.step(new ReplaceStep(0, doc.content.size, new Slice(wanted.content, 0, 0)))
  if (selection instanceof TextSelection) {
    const [anchor, head] = [selection.anchor, selection.head].map((position) => caretIn(position, doc, before, match) ?? tr.mapping.map(position, -1)) as [number, number]
    tr.setSelection(TextSelection.between(tr.doc.resolve(anchor), tr.doc.resolve(head)))
  }
  return tr.setStoredMarks(storedMarks)
}
