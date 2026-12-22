import type { CadChangeRow } from '@/lib/cad/wire'
import { boxOf, type Box, type Frame, type PlanShape, type Point } from './plan-shapes'

export interface PlanLabel {
  guid: string
  at: Point
  lines: readonly string[]
}

const LETTER = 6.2
const ANCHOR_LETTER = 5.3
export const LINE = 13
const LONGEST = 16
const STAMP_LINES = 2
const PLACES: readonly Point[] = [
  [0, 0],
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
]

const overlap = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top

export const sameElement = (guid: string): string => guid.toUpperCase()

/** The text at an element is its value after the change: a room's stamp, a new number. */
export function wordsAtElements(
  rows: readonly CadChangeRow[],
  print: (row: CadChangeRow) => string
): Map<string, string[]> {
  const byField = new Map<string | null, Set<string>>()
  for (const row of rows) {
    const values = byField.get(row.field) ?? new Set()
    byField.set(row.field, values.add(print(row)))
  }
  const words = new Map<string, string[]>()
  for (const row of rows) {
    if (row.guid === null || row.action === 'delete' || row.after === null || row.after === undefined)
      continue
    const text = print(row)
    const tellsApart = (byField.get(row.field)?.size ?? 0) > 1
    if (text.length > LONGEST || (row.type !== 'Zone' && !tellsApart)) continue
    const key = sameElement(row.guid)
    const lines = words.get(key) ?? []
    if (lines.length < STAMP_LINES) words.set(key, [...lines, text])
  }
  return words
}

const sizeOf = (
  lines: readonly string[],
  letter = LETTER
): { width: number; height: number } => ({
  width: Math.max(...lines.map((line) => line.length)) * letter,
  height: lines.length * LINE,
})

const centreOf = (points: readonly Point[], frame: Frame): { box: Box; centre: Point } => {
  const box = boxOf(points.map(frame.at))
  return { box, centre: [(box.left + box.right) / 2, (box.bottom + box.top) / 2] }
}

const around = ([x, y]: Point, width: number, height: number): Box => ({
  left: x - width / 2,
  right: x + width / 2,
  bottom: y - height / 2,
  top: y + height / 2,
})

export interface PlacedLabels {
  labels: PlanLabel[]
  dots: { guid: string; at: Point }[]
}

/** A room's stamp stands in the room; a number stands at its element only in the larger plan. */
export function placeLabels(
  shapes: readonly PlanShape[],
  words: ReadonlyMap<string, readonly string[]>,
  frame: Frame,
  closer: boolean
): PlacedLabels {
  const taken: Box[] = []
  const dots: PlacedLabels['dots'] = []
  let crowded = !closer
  const labels = shapes.flatMap((shape): PlanLabel[] => {
    const lines = shape.guid ? words.get(sameElement(shape.guid)) : undefined
    if (!shape.guid || !lines) return []
    const { width, height } = sizeOf(lines)
    const { box: own, centre } = centreOf(shape.points, frame)
    const room = shape.type === 'Zone'
    if (!room) dots.push({ guid: shape.guid, at: centre })
    for (const [dx, dy] of room ? PLACES.slice(0, 1) : PLACES) {
      const at: Point = [
        centre[0] + dx * ((own.right - own.left + width) / 2 + 3),
        centre[1] + dy * ((own.top - own.bottom + height) / 2 + 2),
      ]
      const box = around(at, width, height)
      const inside =
        box.left >= 0 && box.right <= frame.width && box.bottom >= 0 && box.top <= frame.height
      if (!inside || taken.some((other) => overlap(box, other))) continue
      taken.push(box)
      return [{ guid: shape.guid, at, lines }]
    }
    crowded = true
    return []
  })
  return crowded && dots.length > 0 ? { labels: [], dots } : { labels, dots: [] }
}

const ANCHORS = 5
const DOT = 11

/** A few names to find one's way by: first the rooms that exist once, such as the stairwell. */
export function anchorsOf(
  shapes: readonly PlanShape[],
  { labels, dots }: PlacedLabels,
  frame: Frame
): { at: Point; name: string }[] {
  const named = shapes.flatMap((shape) =>
    shape.name && shape.role === 'context' ? [{ shape, name: shape.name }] : []
  )
  const often = new Map<string, number>()
  for (const { name } of named) often.set(name, (often.get(name) ?? 0) + 1)
  const boxes = [
    ...labels.map(({ at, lines }) => {
      const { width, height } = sizeOf(lines)
      return around(at, width, height)
    }),
    ...dots.map(({ at }) => around(at, DOT, DOT)),
  ]
  const told = new Set<string>()
  return named
    .map((one) => ({ ...one, ...centreOf(one.shape.points, frame), times: often.get(one.name) ?? 0 }))
    .sort(
      (a, b) =>
        a.times - b.times ||
        (b.box.right - b.box.left) * (b.box.top - b.box.bottom) -
          (a.box.right - a.box.left) * (a.box.top - a.box.bottom)
    )
    .flatMap(({ name, box, centre }) => {
      const { width, height } = sizeOf([name], ANCHOR_LETTER)
      const own = around(centre, width, height)
      const fits =
        width <= box.right - box.left &&
        own.left >= 0 &&
        own.right <= frame.width &&
        own.bottom >= 0 &&
        own.top <= frame.height
      if (!fits || told.size >= ANCHORS || told.has(name) || boxes.some((one) => overlap(own, one)))
        return []
      told.add(name)
      boxes.push(own)
      return [{ at: centre, name }]
    })
}
