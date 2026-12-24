import type { Node as PageNode } from '@tiptap/pm/model'
import { commonPairs } from './align'
import { fitted, settledKind } from './fitted'
import { mergedTable } from './table'
import { cutBefore, lineContent, mergedUnits, unitsOf, type Unit } from './line'
import { isHeaded, linesIn, matchOf, type Match } from './match'
import { isEmpty, keyOf, placesOf, spokenBy, wordsOf, type Place, type Words } from './places'
import { SIDES, both, inOrder, only, type Both, type Side } from './sides'

const GONE_WHEN_EMPTY: ReadonlySet<string> = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote', 'callout', 'officeBlock', 'columns'])

class Merge {
  private readonly matches: Both<Match>
  private readonly said = new Map<Place, Unit[]>()
  private readonly absorbed = new Set<Place>()
  private readonly cutOrder = new Map<Place, number>()

  constructor(
    private readonly base: Place,
    private readonly now: Both<Place>,
    options: { withMoves: boolean }
  ) {
    this.matches = both((side) => matchOf(base, now[side], options))
    this.mergeCutLines()
  }

  page(): PageNode {
    return fitted(this.base.node.type, null, this.children(this.base, this.now))
  }

  private mergeCutLines(): void {
    const runs: Place[][] = []
    for (const line of linesIn(this.base)) {
      if (SIDES.some((side) => this.matches[side].joined.has(line))) runs[runs.length - 1]?.push(line)
      else runs.push([line])
    }
    for (const run of runs) {
      if (run.length === 1 && !SIDES.some((side) => this.matches[side].tails.has(run[0] as Place))) continue
      const before = run.flatMap((line, at) => [...(at === 0 ? [] : [cutBefore(line)]), ...unitsOf(line.node)])
      const now = both((side) => {
        const { nowOf, tails } = this.matches[side]
        return run.flatMap((line, at) => {
          const own = nowOf.get(line)
          const parts = own ? [own, ...(tails.get(line) ?? [])] : []
          return parts.flatMap((part, index) => [...(at === 0 && index === 0 ? [] : [cutBefore(part)]), ...unitsOf(part.node)])
        })
      })
      run.slice(1).forEach((line) => this.absorbed.add(line))
      let line = run[0] as Place
      this.said.set(line, [])
      for (const unit of mergedUnits(before, now)) {
        if (unit.cut) {
          line = unit.cut
          const place = this.cutOrder.size
          this.cutOrder.set(line, place)
          if (unit.twin) {
            this.absorbed.add(unit.twin)
            this.cutOrder.set(unit.twin, place)
          }
          this.absorbed.delete(line)
          this.said.set(line, [])
        } else this.said.get(line)?.push(unit)
      }
    }
  }

  private placedBy(base: Place): Side | null {
    return SIDES.find((side) => this.matches[side].moved.has(base)) ?? null
  }

  private children(base: Place | null, now: Both<Place | null>): PageNode[] {
    const before = base?.children ?? []
    const steps = inOrder(before, [now[0]?.children ?? [], now[1]?.children ?? []], {
      stays: both((side) => (child) => {
        const old = this.matches[side].baseOf.get(child)
        return old && old.parent === base && base !== null && !this.matches[side].moved.has(old) ? before.indexOf(old) : null
      }),
      shared: (one, other) => commonPairs(this.keysOfNew(one, 0), this.keysOfNew(other, 1)),
      isBlank: ({ node }) => isEmpty(node),
      rank: (place) => this.cutOrder.get(place) ?? (place.children[0] ? this.cutOrder.get(place.children[0]) : undefined) ?? null,
    })
    return steps.flatMap(({ base: old, now: items }): PageNode[] => {
      if (old) return this.placedBy(old) === null ? this.block(old, items) : []
      const side: Side = items[0] ? 0 : 1
      const moved = this.matches[side].baseOf.get(items[side] as Place)
      if (!moved) return this.added(items)
      return this.placedBy(moved) === side ? this.block(moved, both((of) => this.matches[of].nowOf.get(moved) ?? null)) : []
    })
  }

  private keysOfNew(places: readonly Place[], side: Side): string[] {
    return places.map((place, at) => (this.matches[side].baseOf.has(place) ? `moved ${side} ${at}` : keyOf(place.node)))
  }

  private added(now: Both<Place | null>): PageNode[] {
    const place = (now[0] ?? now[1]) as Place
    const { node } = place
    if (this.absorbed.has(place)) return []
    if (node.isTextblock) return [this.saying(node, this.said.get(place))]
    if (node.isLeaf || node.type.name === 'table') return [node]
    const children = this.children(null, now)
    return !isEmpty(node) && children.every(isEmpty) ? [] : [fitted(node.type, node.attrs, children)]
  }

  private saying(line: PageNode, units: readonly Unit[] | undefined): PageNode {
    return units ? line.type.create(line.attrs, lineContent(units, line.type), line.marks) : line
  }

  private block(base: Place, now: Both<Place | null>): PageNode[] {
    if (this.absorbed.has(base)) return []
    const [one, other] = now
    if (one && other) return this.changedByBoth(base, [one, other])
    if (one) return this.takenOut(base, 0, one)
    return other ? this.takenOut(base, 1, other) : []
  }

  private takenOut(base: Place, side: Side, { node, children }: Place): PageNode[] {
    if (node.isTextblock || node.isLeaf) {
      const units = this.said.get(base)
      if (units) return units.length > 0 ? [this.saying(node, units)] : []
      return spokenBy(node) === spokenBy(base.node) ? [] : [node]
    }
    if (node.type.name === 'table') return spokenBy(node) === spokenBy(base.node) ? [] : [node]
    const left = this.children(base, only(side, this.matches[side].nowOf.get(base) as Place))
    if (left.every(isEmpty)) return []
    const head = isHeaded(node) && children[0] ? children[0].node : null
    return [fitted(node.type, node.attrs, head && !left.some((child) => child.type === head.type) ? [head, ...left] : left)]
  }

  private changedByBoth(base: Place, now: Both<Place>): PageNode[] {
    const { type, attrs } = settledKind(base.node, [now[0].node, now[1].node])
    if (type.isTextblock) {
      const units = this.said.get(base) ?? mergedUnits(unitsOf(base.node), both((side) => unitsOf(now[side].node)))
      return [type.create(attrs, lineContent(units, type))]
    }
    if (type.isLeaf) {
      const [one, other] = [now[0].node, now[1].node]
      const areBothRewritten = one.attrs.value !== other.attrs.value && one.attrs.value !== base.node.attrs.value && other.attrs.value !== base.node.attrs.value
      return areBothRewritten ? [one, other] : [type.create(attrs)]
    }
    if (type.name === 'table') return this.table(base, now, attrs)
    const children = this.children(base, now)
    return children.length === 0 && GONE_WHEN_EMPTY.has(type.name) ? [] : [fitted(type, attrs, children)]
  }

  private table(base: Place, now: Both<Place>, attrs: PageNode['attrs']): PageNode[] {
    const merged = mergedTable(base, now, attrs, {
      matches: this.matches,
      placedBy: (row) => this.placedBy(row),
      cell: (before, cells) => ({
        attrs: settledKind(before.node, [cells[0].node, cells[1].node]).attrs,
        line: this.changedByBoth(before.children[0] as Place, both((side) => cells[side].children[0] as Place))[0] as PageNode,
      }),
    })
    return merged ? [merged] : []
  }
}

function wordsKept(merged: PageNode, base: PageNode, now: Both<PageNode>): 'each once' | 'some twice' | 'some lost' {
  const [before, one, other, after] = [base, now[0], now[1], merged].map(wordsOf) as [Words, Words, Words, Words]
  const counted = [...new Set([...before.keys(), ...one.keys(), ...other.keys()])].map((word) => {
    const [had, ones, others, has] = [before, one, other, after].map((words) => words.get(word) ?? 0) as [number, number, number, number]
    const atLeast = ones > had || others > had ? Math.max(ones, others) : Math.min(ones, others)
    return { isLost: has < atLeast, isTwice: has > had + Math.max(0, ones - had) + Math.max(0, others - had) }
  })
  if (counted.some(({ isLost }) => isLost)) return 'some lost'
  return counted.some(({ isTwice }) => isTwice) ? 'some twice' : 'each once'
}

const oneAfterTheOther = (base: PageNode, [one, other]: Both<PageNode>): PageNode => {
  const known = new Set([...base.children, ...one.children].map(keyOf))
  return fitted(one.type, null, [...one.children, ...other.children.filter((block) => !known.has(keyOf(block)))])
}

export function mergedPage(base: PageNode, mine: PageNode, theirs: PageNode): PageNode {
  if (mine.eq(theirs) || theirs.eq(base)) return mine
  if (mine.eq(base)) return theirs
  const now: Both<PageNode> = keyOf(mine) < keyOf(theirs) ? [mine, theirs] : [theirs, mine]
  const [before, ...places] = [base, ...now].map((page) => placesOf(page)) as [Place, Place, Place]
  let withDoubles: PageNode | null = null
  for (const withMoves of [true, false]) {
    const merged = new Merge(before, places, { withMoves }).page()
    const kept = wordsKept(merged, base, now)
    if (kept === 'each once') return merged
    if (kept === 'some twice') withDoubles ??= merged
  }
  return withDoubles ?? oneAfterTheOther(base, now)
}
