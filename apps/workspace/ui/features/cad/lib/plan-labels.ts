import type { CadChangeRow } from '@/lib/cad/wire'
import { boxOf, type Box, type Frame, type PlanShape, type Point } from './plan-shapes'

export interface PlanLabel {
  guid: string
  at: Point
  lines: readonly string[]
  from?: Point
}

const LETTER = 6.2
const ANCHOR_LETTER = 5.3
export const LINE = 13
const LONGEST = 16
const STAMP_LINES = 2
const DIRECTIONS: readonly Point[] = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
  [0.8, -0.8],
  [-0.8, -0.8],
  [0.8, 0.8],
  [-0.8, 0.8],
]
const RINGS = [2, 12, 24, 38] as const
const LED_FROM = 12
const MARK = 9
const RING = 16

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
  unit: number,
  letter = LETTER
): { width: number; height: number } => ({
  width: Math.max(...lines.map((line) => line.length)) * letter * unit,
  height: lines.length * LINE * unit,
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

/** A room's stamp stands in the room, a new number at its element or on a line to it. A dot is left where no number fits. */
export function placeLabels(
  shapes: readonly PlanShape[],
  words: ReadonlyMap<string, readonly string[]>,
  frame: Frame,
  unit = 1,
  isRinged: (guid: string) => boolean = () => false
): PlacedLabels {
  const worded = shapes.flatMap((shape) => {
    const lines = shape.guid ? words.get(sameElement(shape.guid)) : undefined
    return shape.guid && lines
      ? [{ guid: shape.guid, lines, room: shape.type === 'Zone', ...centreOf(shape.points, frame) }]
      : []
  })
  const sizeOfMark = (guid: string): number => (isRinged(guid) ? RING : MARK)
  const marks = worded.flatMap(({ guid, room, centre }) => (room ? [] : [{ guid, box: around(centre, sizeOfMark(guid), sizeOfMark(guid)) }]))
  const taken: Box[] = []
  const labels: PlanLabel[] = []
  const dots: PlacedLabels['dots'] = []
  const isFree = (box: Box, guid: string): boolean =>
    box.left >= 0 &&
    box.right <= frame.width &&
    box.bottom >= 0 &&
    box.top <= frame.height &&
    !taken.some((other) => overlap(box, other)) &&
    !marks.some((mark) => mark.guid !== guid && overlap(box, mark.box))
  for (const { guid, lines, room, box: own, centre } of worded) {
    const { width, height } = sizeOf(lines, unit)
    const ring = isRinged(guid) ? RING : 0
    const wide = Math.max(own.right - own.left, ring)
    const high = Math.max(own.top - own.bottom, ring)
    const places: { at: Point; led: boolean }[] = room
      ? [{ at: centre, led: false }]
      : RINGS.flatMap((away) =>
          DIRECTIONS.map(([dx, dy]) => ({
            at: [
              centre[0] + dx * ((wide + width) / 2 + away),
              centre[1] + dy * ((high + height) / 2 + away),
            ] as Point,
            led: away >= LED_FROM,
          }))
        )
    const place = places.find(({ at }) => isFree(around(at, width, height), guid))
    if (place) {
      taken.push(around(place.at, width, height))
      labels.push({ guid, at: place.at, lines, ...(place.led ? { from: centre } : {}) })
    } else if (!room) dots.push({ guid, at: centre })
  }
  return { labels, dots }
}

const ANCHORS = 14
const DOT = 11

/** The rooms' names, where they fit: first those that exist once, such as the stairwell. */
export function anchorsOf(
  shapes: readonly PlanShape[],
  { labels, dots }: PlacedLabels,
  frame: Frame,
  unit = 1
): { at: Point; name: string }[] {
  const named = shapes.flatMap((shape) =>
    shape.name && shape.role === 'context' ? [{ shape, name: shape.name }] : []
  )
  const often = new Map<string, number>()
  for (const { name } of named) often.set(name, (often.get(name) ?? 0) + 1)
  const boxes = [
    ...labels.map(({ at, lines }) => {
      const { width, height } = sizeOf(lines, unit)
      return around(at, width, height)
    }),
    ...dots.map(({ at }) => around(at, DOT, DOT)),
  ]
  return named
    .map((one) => ({ ...one, ...centreOf(one.shape.points, frame), times: often.get(one.name) ?? 0 }))
    .sort(
      (a, b) =>
        a.times - b.times ||
        (b.box.right - b.box.left) * (b.box.top - b.box.bottom) -
          (a.box.right - a.box.left) * (a.box.top - a.box.bottom)
    )
    .flatMap(({ name, box, centre }) => {
      const { width, height } = sizeOf([name], unit, ANCHOR_LETTER)
      const own = around(centre, width, height)
      const fits =
        width <= box.right - box.left &&
        own.left >= 0 &&
        own.right <= frame.width &&
        own.bottom >= 0 &&
        own.top <= frame.height
      if (!fits || boxes.some((one) => overlap(own, one)))
        return []
      boxes.push(own)
      return [{ at: centre, name }]
    })
    .slice(0, ANCHORS)
}
