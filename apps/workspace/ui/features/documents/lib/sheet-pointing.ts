import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { TapeCount, TapeRooms } from '@/lib/drawing-tape/wire'

export type ShareBox = [number, number, number, number]
/** Where a pointer stands on the page lying under `element`, as shares of it. */
export const share = (element: HTMLElement, event: { clientX: number; clientY: number }): PagePoint | null => {
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)]
}

export const px = (points: readonly PagePoint[], size: PageSize) => points.map(([x, y]) => [x * size.width, y * size.height] as const)

export interface PageSize {
  width: number
  height: number
}

type Corner = readonly [number, number]

export function inside([x, y]: Corner, polygon: readonly Corner[]): boolean {
  let hit = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

export function polygonArea(polygon: readonly Corner[]): number {
  let sum = 0
  for (let i = 0; i < polygon.length; i += 1) {
    const [x0, y0] = polygon[i]
    const [x1, y1] = polygon[(i + 1) % polygon.length]
    sum += x0 * y1 - x1 * y0
  }
  return Math.abs(sum / 2)
}

export function roomAt(found: TapeRooms | null, at: PagePoint): number | null {
  if (!found) return null
  let best: number | null = null
  let smallest = Infinity
  found.rooms.forEach((room, index) => {
    if (!inside(at, room.points)) return
    const area = polygonArea(room.points)
    if (area < smallest) {
      smallest = area
      best = index
    }
  })
  return best
}

export function boundsOf(points: readonly Corner[]): ShareBox {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top]
}

const SYMBOL_REACH_PX = 14
const SYMBOL_FEWEST_SEGMENTS = 3

export function symbolAt(segments: readonly number[], at: PagePoint, size: PageSize): ShareBox | null {
  if (size.width <= 0 || size.height <= 0) return null
  const reachX = SYMBOL_REACH_PX / size.width
  const reachY = SYMBOL_REACH_PX / size.height
  const near: PagePoint[] = []
  let count = 0
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ends: PagePoint[] = [
      [segments[i], segments[i + 1]],
      [segments[i + 2], segments[i + 3]],
    ]
    const mid: PagePoint = [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2]
    const long = Math.hypot((ends[1][0] - ends[0][0]) * size.width, (ends[1][1] - ends[0][1]) * size.height) > SYMBOL_REACH_PX * 3
    if (long) continue
    if ([...ends, mid].some(([x, y]) => Math.abs(x - at[0]) <= reachX && Math.abs(y - at[1]) <= reachY)) {
      count += 1
      near.push(...ends)
    }
  }
  if (count < SYMBOL_FEWEST_SEGMENTS) return null
  return boundsOf(near)
}

export const exampleCorners = ([x, y, w, h]: ShareBox): [PagePoint, PagePoint] => [
  [x, y],
  [x + w, y + h],
]

export interface CountHit {
  box: ShareBox
  sure: boolean
}

export type SymbolKind = NonNullable<TapeCount['symbol']>['kind']

export interface SymbolCount {
  kind: SymbolKind | null
  lookedFor: string | null
  meaning: string | null
  example: ShareBox
  hits: CountHit[]
  kinds: TapeCount['kinds']
  read: boolean | null
  exampleInLegend: boolean
  notLookedAt: number
  leftOut: number
  unread: readonly ShareBox[]
}

export function symbolCountOf(count: TapeCount): SymbolCount {
  return {
    kind: count.symbol?.kind ?? null,
    lookedFor: count.lookedFor ?? null,
    meaning: count.symbol?.meaning ?? null,
    example: count.example,
    hits: [
      ...(count.pointed && !count.exampleInLegend ? [{ box: count.example, sure: true }] : []),
      ...count.boxes.map((box) => ({ box, sure: true })),
      ...count.unsure.map((box) => ({ box, sure: false })),
    ],
    kinds: count.kinds,
    read: count.read ?? null,
    exampleInLegend: count.exampleInLegend ?? false,
    notLookedAt: count.notLookedAt ?? 0,
    leftOut: count.leftOut ?? 0,
    unread: count.unread ?? [],
  }
}

const centre = ([x, y, w, h]: ShareBox): PagePoint => [x + w / 2, y + h / 2]

export const centreOf = centre

export const holds = ([x, y, w, h]: ShareBox, [px, py]: PagePoint, slack = 0): boolean =>
  px >= x - slack && px <= x + w + slack && py >= y - slack && py <= y + h + slack

export interface ShownHit extends CountHit {
  index: number
  accepted: boolean
  place: number | null
}

export function hitsWithin(count: SymbolCount, scope: ShareBox | null, removed: ReadonlySet<number>, kept: ReadonlySet<number>): ShownHit[] {
  let places = 0
  return count.hits.flatMap((hit, index) => {
    const [cx, cy] = centre(hit.box)
    if (scope && !(cx >= scope[0] && cx <= scope[0] + scope[2] && cy >= scope[1] && cy <= scope[1] + scope[3])) return []
    const place = hit.sure ? null : (places += 1)
    if (removed.has(index)) return []
    const accepted = !hit.sure && kept.has(index)
    return [{ box: hit.box, sure: hit.sure || accepted, accepted, place, index }]
  })
}

export const counted = (hits: readonly ShownHit[]): ShownHit[] => hits.filter((hit) => hit.sure)

export const toCheck = (hits: readonly ShownHit[]): ShownHit[] => hits.filter((hit) => !hit.sure)

export function boundsOfBoxes(boxes: readonly ShareBox[]): ShareBox | null {
  if (boxes.length === 0) return null
  return boundsOf(boxes.flatMap(([x, y, w, h]): PagePoint[] => [
    [x, y],
    [x + w, y + h],
  ]))
}

export function boxFrom(a: PagePoint, b: PagePoint): ShareBox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
}

export interface Trace {
  page: number
  points: PagePoint[]
  closed: boolean
}

const near = (a: PagePoint, b: PagePoint, size: PageSize, px: number) =>
  Math.hypot((a[0] - b[0]) * size.width, (a[1] - b[1]) * size.height) <= px

export const TRACE_REACH_PX = 14

export function traceDrag(trace: Trace | null, page: number, from: PagePoint, to: PagePoint, size: PageSize): Trace {
  const last = trace && !trace.closed && trace.page === page ? trace.points[trace.points.length - 1] : null
  if (trace && last && near(from, last, size, TRACE_REACH_PX)) {
    const [first] = trace.points
    if (trace.points.length >= 3 && near(to, first, size, TRACE_REACH_PX)) return { ...trace, closed: true }
    return { ...trace, points: [...trace.points, to] }
  }
  return { page, points: [from, to], closed: false }
}

export function traceClose(trace: Trace | null, page: number, at: PagePoint, size: PageSize): Trace | null {
  if (!trace || trace.closed || trace.page !== page || trace.points.length < 3) return null
  return near(at, trace.points[0], size, TRACE_REACH_PX) ? { ...trace, closed: true } : null
}

export const traceShape = (trace: Trace): 'line' | 'path' | 'polygon' =>
  trace.closed ? 'polygon' : trace.points.length > 2 ? 'path' : 'line'
