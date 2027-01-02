export type Point = readonly [x: number, y: number]

export type PlanRole = 'changed' | 'context' | 'left'

export interface Rise {
  base: number
  height: number
}

export interface PlanShape {
  guid: string | null
  type: string
  points: readonly Point[]
  closed: boolean
  role: PlanRole
  leftBy?: string
  color?: string
  name?: string | null
  base?: number
  height?: number
  was?: Rise
}

export interface StoryBelow {
  base: number
  height: number
  outlines: readonly (readonly Point[])[]
}

export interface StoryPlan {
  story: number | null
  storyName: string | null
  shapes: readonly PlanShape[]
  elevation?: number
  height?: number
  below?: readonly StoryBelow[]
}

export interface Frame {
  width: number
  height: number
  scale: number
  at: (point: Point) => Point
}

export interface Box {
  left: number
  right: number
  bottom: number
  top: number
}

export function onlyWhereItStays(shapes: readonly PlanShape[], stays: (guid: string) => boolean): PlanShape[] {
  const back = new Set(shapes.flatMap(({ leftBy }) => (leftBy && stays(leftBy) ? [leftBy] : [])))
  return shapes.flatMap((shape): PlanShape[] => {
    if (shape.leftBy && back.has(shape.leftBy)) return [{ ...shape, guid: shape.leftBy, role: 'changed' }]
    if (shape.guid && back.has(shape.guid)) return []
    return [shape.guid && shape.was && stays(shape.guid) ? { ...shape, ...shape.was, was: undefined } : shape]
  })
}

export const WIDTH = 340
const MAX_HEIGHT = 290
const MARGIN = 10
const SMALLEST_VIEW = 7
const CROP_BELOW = 0.45

export function boxOf(points: readonly Point[]): Box {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  }
}

const areaOf = ({ left, right, bottom, top }: Box): number => (right - left) * (top - bottom)

function grown({ left, right, bottom, top }: Box, by: number): Box {
  return { left: left - by, right: right + by, bottom: bottom - by, top: top + by }
}

function atLeast(box: Box, size: number): Box {
  const x = Math.max(0, size - (box.right - box.left)) / 2
  const y = Math.max(0, size - (box.top - box.bottom)) / 2
  return { left: box.left - x, right: box.right + x, bottom: box.bottom - y, top: box.top + y }
}

function filled(box: Box, whole: Box): Box {
  const wanted =
    ((box.top - box.bottom) * (WIDTH - 2 * MARGIN)) / (MAX_HEIGHT - 2 * MARGIN)
  const width = Math.min(Math.max(wanted, box.right - box.left), whole.right - whole.left)
  const centred = (box.left + box.right - width) / 2
  const left = Math.min(Math.max(centred, whole.left), whole.right - width)
  return { ...box, left, right: left + width }
}

const within = (box: Box, limit: Box): Box => ({
  left: Math.max(box.left, limit.left),
  right: Math.min(box.right, limit.right),
  bottom: Math.max(box.bottom, limit.bottom),
  top: Math.min(box.top, limit.top),
})

/** The whole story, or only its part around the change when that is much smaller. */
export function frameOf(shapes: readonly PlanShape[], zoom = 1): Frame | null {
  const all = shapes.flatMap((shape) => shape.points)
  if (all.length === 0) return null
  const whole = boxOf(all)
  const told = shapes.filter(({ role }) => role !== 'context').flatMap((shape) => shape.points)
  const near = told.length > 0 ? within(atLeast(grown(boxOf(told), 1.5), SMALLEST_VIEW), whole) : whole
  const box = atLeast(
    areaOf(near) < areaOf(whole) * CROP_BELOW ? filled(near, whole) : whole,
    0.1
  )
  const scale = Math.min(
    (WIDTH * zoom - 2 * MARGIN) / (box.right - box.left),
    (MAX_HEIGHT * zoom - 2 * MARGIN) / (box.top - box.bottom)
  )
  const inset = (WIDTH * zoom - (box.right - box.left) * scale) / 2
  return {
    width: WIDTH * zoom,
    height: (box.top - box.bottom) * scale + 2 * MARGIN,
    scale,
    at: ([x, y]) => [(x - box.left) * scale + inset, (box.top - y) * scale + MARGIN],
  }
}

export function viewBoxIn(room: number, width: number, height: number): string {
  const taken = Math.max(room, height)
  return `0 ${((height - taken) / 2).toFixed(0)} ${width} ${taken.toFixed(0)}`
}

export function pathOf(points: readonly Point[], closed: boolean): string {
  const steps = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
  return steps.join('') + (closed ? 'Z' : '')
}

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1]
const lengthOf = (a: Point): number => Math.hypot(a[0], a[1])
const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

interface End {
  corners: readonly [number, number]
  middle: Point
  out: Point
}

function endsOf(points: readonly Point[]): readonly [End, End] | null {
  if (points.length !== 4) return null
  const longFirst = lengthOf(minus(points[1], points[0])) >= lengthOf(minus(points[2], points[1]))
  const [a, b, c, d] = longFirst ? [0, 1, 2, 3] : [1, 2, 3, 0]
  const start = middle(points[a], points[d])
  const end = middle(points[b], points[c])
  const along = minus(end, start)
  const size = lengthOf(along)
  if (size === 0) return null
  const out: Point = [along[0] / size, along[1] / size]
  return [
    { corners: [a, d], middle: start, out: [-out[0], -out[1]] },
    { corners: [b, c], middle: end, out },
  ]
}

const MEETS_WITHIN = 0.6
const PARALLEL = 0.7

const standsBeside = (a: PlanShape, b: PlanShape): boolean => {
  const [footA, footB] = [a.base ?? 0, b.base ?? 0]
  return footA < footB + (b.height ?? Infinity) && footB < footA + (a.height ?? Infinity)
}

/** Walls that meet at a corner run to each other's far side, so the corner is filled as in a drawing. */
export function joinCorners(shapes: readonly PlanShape[]): PlanShape[] {
  const walls = shapes.flatMap((shape) => {
    const ends = shape.type === 'Wall' && shape.closed ? endsOf(shape.points) : null
    return ends ? [{ shape, ends }] : []
  })
  const ends = new Map(walls.map((wall) => [wall.shape, wall.ends]))
  return shapes.map((shape) => {
    const own = ends.get(shape)
    if (!own) return shape
    const points = [...shape.points]
    for (const end of own) {
      let reach = 0
      for (const other of walls) {
        if (other.shape === shape || !standsBeside(shape, other.shape)) continue
        const meets = other.ends.some(
          (far) =>
            Math.abs(dot(far.out, end.out)) < PARALLEL &&
            lengthOf(minus(far.middle, end.middle)) < MEETS_WITHIN
        )
        if (!meets) continue
        for (const point of other.shape.points) {
          const beyond = dot(minus(point, end.middle), end.out)
          if (beyond < MEETS_WITHIN) reach = Math.max(reach, beyond)
        }
      }
      for (const corner of end.corners) {
        const [x, y] = points[corner]
        points[corner] = [x + end.out[0] * reach, y + end.out[1] * reach]
      }
    }
    return { ...shape, points }
  })
}

/** Around the building, so that the arrow keys walk from one element to its neighbour. */
export function aroundTheStory<Shape extends { points: readonly Point[] }>(
  shapes: readonly Shape[]
): Shape[] {
  if (shapes.length === 0) return []
  const all = boxOf(shapes.flatMap((shape) => shape.points))
  const centre: Point = [(all.left + all.right) / 2, (all.bottom + all.top) / 2]
  const angle = ({ points }: Shape): number => {
    const box = boxOf(points)
    const [x, y] = minus([(box.left + box.right) / 2, (box.bottom + box.top) / 2], centre)
    return -Math.atan2(y, x)
  }
  return [...shapes].sort((a, b) => angle(a) - angle(b))
}

export function distanceTo(points: readonly Point[], [x, y]: Point): number {
  let inside = false
  let nearest = Number.POSITIVE_INFINITY
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside
    const side = minus(b, a)
    const size = dot(side, side)
    const along = size === 0 ? 0 : Math.max(0, Math.min(1, dot(minus([x, y], a), side) / size))
    nearest = Math.min(nearest, lengthOf(minus([x, y], [a[0] + side[0] * along, a[1] + side[1] * along])))
  })
  return inside ? 0 : nearest
}
