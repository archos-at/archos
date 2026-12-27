import type { Node as PageNode } from '@tiptap/pm/model'
import { alignedPairs, rewrittenPairs, type Comparison, type Pair } from './align'
import { isEmpty, keyOf, kinOf, sharedPart, spokenBy, wordsOf, type Place, type Words } from './places'

export interface ColumnNow {
  readonly index: number
  readonly isMoved: boolean
}

export interface Match {
  readonly nowOf: ReadonlyMap<Place, Place>
  readonly baseOf: ReadonlyMap<Place, Place>
  readonly moved: ReadonlySet<Place>
  readonly tails: ReadonlyMap<Place, readonly Place[]>
  readonly joined: ReadonlyMap<Place, Place>
  readonly columns: ReadonlyMap<Place, ReadonlyMap<number, ColumnNow>>
}

const HEADED: ReadonlySet<string> = new Set(['toggle', 'listItem', 'taskItem', 'tableCell', 'tableHeader'])
export const isHeaded = (node: PageNode): boolean => HEADED.has(node.type.name)
export const isLine = (node: PageNode): boolean => node.isTextblock

const CLOSE_LINE = 0.5
const CLOSE_CONTAINER = 0.3
const CLOSE_ELSEWHERE = 0.45

function commonEdges(one: string, other: string): { start: number; both: number } {
  const most = Math.min(one.length, other.length)
  if (most === 0) return { start: 0, both: 0 }
  let start = 0
  while (start < most && one[start] === other[start]) start += 1
  let end = 0
  while (end < most - start && one[one.length - 1 - end] === other[other.length - 1 - end]) end += 1
  return { start: start / most, both: (start + end) / most }
}

function closeLines(before: PageNode, now: PageNode): number {
  if (isEmpty(before) || isEmpty(now)) return 0
  const { start, both } = commonEdges(spokenBy(before), spokenBy(now))
  const close = Math.max(both, sharedPart(wordsOf(before), wordsOf(now)))
  return close < CLOSE_LINE ? 0 : close * 0.9 + start * 0.1
}

function closeness(before: PageNode, now: PageNode): number {
  if (kinOf(before) !== kinOf(now)) return 0
  if (before.isTextblock) return closeLines(before, now)
  if (before.isLeaf) return 1
  if (isEmpty(before) && isEmpty(now)) return CLOSE_CONTAINER
  const shared = sharedPart(wordsOf(before), wordsOf(now))
  if (shared < CLOSE_CONTAINER) return 0
  if (!isHeaded(before)) return shared
  const heads = closeLines(before.child(0), now.child(0))
  return heads > 0 ? 0.4 + heads * 0.6 : shared * 0.4
}

const canBecome = ({ node: before }: Place, { node: now }: Place): boolean => kinOf(before) === kinOf(now) && isEmpty(before) === isEmpty(now)

const BLOCKS: Comparison<Place> = {
  key: ({ node }) => keyOf(node),
  closeness: (before, now) => closeness(before.node, now.node),
  weight: ({ node }) => 1 + Math.min(1, wordsOf(node).size / 10),
}

export const cellAt = (row: Place | null | undefined, index: number): Place | null => row?.children[index] ?? null
export const widthOf = (table: Place): number => Math.max(0, ...table.children.map((row) => row.children.length))

const everyPlaceIn = (place: Place): Place[] => [place, ...place.children.flatMap(everyPlaceIn)]
export const linesIn = (place: Place): Place[] => everyPlaceIn(place).filter(({ node }) => isLine(node))

const wordsBeyond = (whole: Words, part: Words): Words =>
  new Map([...whole].flatMap(([word, count]) => (count > (part.get(word) ?? 0) ? [[word, count - (part.get(word) ?? 0)] as const] : [])))

function isRestOf(whole: Place, parts: readonly Place[], line: Place): boolean {
  if (isEmpty(line.node)) return false
  const left = parts.reduce((words, { node }) => wordsBeyond(words, wordsOf(node)), wordsOf(whole.node))
  const words = [...wordsOf(line.node).keys()]
  return left.size > 0 && words.filter((word) => left.has(word)).length * 2 >= words.length
}

class Matching {
  readonly nowOf = new Map<Place, Place>()
  readonly baseOf = new Map<Place, Place>()
  readonly moved = new Set<Place>()
  readonly tails = new Map<Place, Place[]>()
  readonly joined = new Map<Place, Place>()
  readonly columns = new Map<Place, Map<number, ColumnNow>>()

  private set(before: Place, now: Place): void {
    this.nowOf.set(before, now)
    this.baseOf.set(now, before)
  }

  pair(before: Place, now: Place): void {
    this.set(before, now)
    if (before.node.type.name === 'table') return this.pairTables(before, now)
    const headed = isHeaded(before.node) && isHeaded(now.node) ? 1 : 0
    if (headed) this.pairFree(before.children[0], now.children[0])
    const [olds, news] = this.childrenOf(before, now, headed)
    for (const [a, b] of alignedPairs(olds, news, BLOCKS)) this.pair(olds[a] as Place, news[b] as Place)
  }

  private childrenOf(before: Place, now: Place, from: number): [Place[], Place[]] {
    return [before.children.slice(from).filter((child) => !this.moved.has(child)), now.children.slice(from).filter((child) => !this.moved.has(this.baseOf.get(child) as Place))]
  }

  private pairFree(before: Place | null | undefined, now: Place | null | undefined): void {
    if (before && now && !this.nowOf.has(before) && !this.baseOf.has(now)) this.pair(before, now)
  }

  pairRewritten(): void {
    for (const [before, now] of [...this.nowOf]) {
      if (before.children.length === 0 || ['table', 'tableRow'].includes(before.node.type.name)) continue
      const [olds, news] = this.childrenOf(before, now, 0)
      const pairs = olds.flatMap((old, a): Pair[] => {
        const b = news.indexOf(this.nowOf.get(old) as Place)
        return b < 0 ? [] : [[a, b]]
      })
      const isFree = (old: Place, child: Place): boolean => !this.nowOf.has(old) && !this.baseOf.has(child) && !this.isTail(child) && !this.joined.has(old) && canBecome(old, child)
      for (const [a, b] of rewrittenPairs(olds, news, pairs, isFree)) this.pair(olds[a] as Place, news[b] as Place)
    }
  }

  private isTail(line: Place): boolean {
    return [...this.tails.values()].some((tails) => tails.some((tail) => tail === line || tail.parent === line))
  }

  private pairTables(before: Place, now: Place): void {
    const rows = alignedPairs(before.children, now.children, BLOCKS)
    const all: Pair[] = [...rows]
    const free = now.children.map((_, index) => index).filter((index) => !rows.some(([, b]) => b === index))
    before.children.forEach((row, a) => {
      if (rows.some(([old]) => old === a) || isEmpty(row.node)) return
      const [found] = free
        .map((index) => ({ index, close: closeness(row.node, (now.children[index] as Place).node) }))
        .filter(({ close }) => close >= CLOSE_ELSEWHERE)
        .sort((one, other) => other.close - one.close)
      if (!found) return
      this.moved.add(row)
      free.splice(free.indexOf(found.index), 1)
      all.push([a, found.index])
    })
    const rewritten = rewrittenPairs(before.children, now.children, rows, (row, other) => !all.some(([a, b]) => before.children[a] === row || now.children[b] === other) && canBecome(row, other))
    all.push(...rewritten)
    const columns = this.pairColumns(before, now, all)
    this.columns.set(before, columns)
    for (const [a, b] of all) {
      const [old, row] = [before.children[a] as Place, now.children[b] as Place]
      this.set(old, row)
      for (const [from, to] of columns) this.pairFree(cellAt(old, from), cellAt(row, to.index))
    }
  }

  private pairColumns(before: Place, now: Place, rows: readonly Pair[]): Map<number, ColumnNow> {
    const said = (table: Place, row: number, column: number): string => {
      const cell = cellAt(table.children[row], column)
      return cell ? spokenBy(cell.node) : ''
    }
    const downOf = (table: Place) => (index: number) => rows.map(([a, b]) => said(table, table === before ? a : b, index))
    const [olds, news] = [before, now].map((table) => Array.from({ length: widthOf(table) }, (_, index) => downOf(table)(index))) as [string[][], string[][]]
    const comparison: Comparison<string[]> = {
      key: (cells) => JSON.stringify(cells),
      closeness: (one, other) =>
        one.reduce((sum, text, at) => sum + (text === other[at] ? (text === '' ? 0.1 : 1) : text === '' || other[at] === '' ? 0 : commonEdges(text, other[at] as string).both), 0) / Math.max(1, rows.length),
      weight: () => 1,
    }
    const stayed = alignedPairs(olds, news, comparison)
    const pairs = new Map([...stayed, ...rewrittenPairs(olds, news, stayed, () => true)].map(([from, index]) => [from, { index, isMoved: false }]))
    const taken = new Set([...pairs.values()].map(({ index }) => index))
    olds.forEach((cells, index) => {
      if (pairs.has(index) || cells.every((text) => text === '')) return
      const at = news.findIndex((other, there) => !taken.has(there) && comparison.key(other) === comparison.key(cells))
      if (at < 0) return
      pairs.set(index, { index: at, isMoved: true })
      taken.add(at)
    })
    return pairs
  }

  pairMoved(before: Place, now: Place): void {
    const isFree = (known: ReadonlyMap<Place, Place>) => (place: Place) =>
      !known.has(place) && place.parent !== null && !isEmpty(place.node) && !['tableRow', 'cell'].includes(kinOf(place.node))
    const news = everyPlaceIn(now).filter(isFree(this.baseOf))
    if (news.length === 0) return
    const byKey = new Map<string, Place[]>()
    for (const place of news) byKey.set(keyOf(place.node), [...(byKey.get(keyOf(place.node)) ?? []), place])
    const take = (old: Place, found: Place | undefined): void => {
      if (!found || this.nowOf.has(old) || this.baseOf.has(found)) return
      this.moved.add(old)
      this.pair(old, found)
    }
    const olds = everyPlaceIn(before).filter(isFree(this.nowOf))
    for (const old of olds) take(old, this.nowOf.has(old) ? undefined : byKey.get(keyOf(old.node))?.find((place) => !this.baseOf.has(place)))
    for (const old of olds) {
      if (this.nowOf.has(old)) continue
      const near = news.filter((place) => !this.baseOf.has(place)).map((place) => ({ place, close: closeness(old.node, place.node) }))
      take(old, near.filter(({ close }) => close >= CLOSE_ELSEWHERE).sort((one, other) => other.close - one.close)[0]?.place)
    }
  }

  private isItemCutBefore(next: Place, line: Place, whole: Place): boolean {
    const [rest, item, old] = [next.parent, line.parent, whole.parent]
    const areHeads = [rest, item, old].every((place, at) => place !== null && isHeaded(place.node) && place.children[0] === [next, line, whole][at])
    if (!areHeads || !rest || !item || !old || rest.parent !== item.parent || this.baseOf.get(rest) !== old || this.baseOf.has(item) || this.moved.has(old)) return false
    for (const child of rest.children.slice(1)) {
      const known = this.baseOf.get(child)
      if (known?.parent === old) this.moved.add(known)
    }
    this.baseOf.delete(rest)
    this.set(old, item)
    return true
  }

  findCutsAndJoins(before: Place, now: Place): void {
    const areBeside = (one: Place | undefined, other: Place): one is Place => one !== undefined && one.parent === other.parent
    const nows = linesIn(now)
    nows.forEach((line, at) => {
      const next = nows[at + 1]
      const whole = next && this.baseOf.get(next)
      if (this.baseOf.has(line) || !whole || this.moved.has(whole) || !isRestOf(whole, [next], line)) return
      if (!areBeside(next, line) && !this.isItemCutBefore(next, line, whole)) return
      this.baseOf.delete(next)
      this.set(whole, line)
    })
    const olds = linesIn(before)
    olds.forEach((line, at) => {
      const next = olds[at + 1]
      const whole = next && this.nowOf.get(next)
      if (this.nowOf.has(line) || !areBeside(next, line) || !whole || this.moved.has(next) || !isRestOf(whole, [next], line)) return
      this.nowOf.delete(next)
      this.set(line, whole)
    })
    let head: Place | null = null
    for (const line of nows) {
      const whole = this.baseOf.get(line)
      if (whole) {
        head = whole
        continue
      }
      const heads: Place[] = head ? [this.nowOf.get(head) as Place, ...(this.tails.get(head) ?? [])] : []
      if (head && isRestOf(head, heads, line)) this.tails.set(head, [...(this.tails.get(head) ?? []), line])
      else head = null
    }
    let first: Place | null = null
    let run: Place[] = []
    for (const line of olds) {
      if (this.nowOf.has(line)) {
        first = this.tails.has(line) ? null : line
        run = [line]
        continue
      }
      const whole = first && this.nowOf.get(first)
      if (first && whole && isRestOf(whole, run, line)) {
        this.joined.set(line, first)
        run.push(line)
      } else first = null
    }
  }
}

export function matchOf(before: Place, now: Place, { withMoves = true } = {}): Match {
  const matching = new Matching()
  matching.pair(before, now)
  if (withMoves) {
    matching.pairMoved(before, now)
    matching.findCutsAndJoins(before, now)
  }
  matching.pairRewritten()
  return matching
}
