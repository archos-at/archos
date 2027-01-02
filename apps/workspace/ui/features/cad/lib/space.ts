import { boxOf, distanceTo, frameOf, type Frame, type PlanShape, type Point, type StoryPlan } from './plan-shapes'

export type Spot = readonly [x: number, y: number, z: number]

/** Looks at the story from above at `pitch`, turned by `yaw`. A pitch of a quarter turn is the plan. */
export interface Camera {
  yaw: number
  pitch: number
  scale: number
  centre: Spot
  middle: Point
}

export interface Block {
  footprint: readonly Point[]
  base: number
  top: number
}

export interface Face {
  points: readonly Point[]
  shade: number
  towards: boolean
}

export const PITCH = (33 * Math.PI) / 180
const QUARTER = Math.PI / 2
const WIDTH = 340
const HEIGHT = 300
const MARGIN = 10
const CORNER_ON = (32 * Math.PI) / 180
const THIN = 0.08
const CLEARLY_MORE = 1.25
const CEILING = 1
const OPENINGS: ReadonlySet<string> = new Set(['Door', 'Window'])

export const isOpening = ({ type }: PlanShape): boolean => OPENINGS.has(type)
export const isUpright = (shape: PlanShape): boolean => shape.height !== undefined && shape.type !== 'Slab'
/** A ceiling belongs to the story below it and would cover the rooms. */
export const isCeiling = ({ type, base }: PlanShape): boolean => type === 'Slab' && (base ?? 0) > CEILING
export const hasHeights = ({ shapes }: StoryPlan): boolean => shapes.some(isUpright)

export function project({ yaw, pitch, scale, centre, middle }: Camera): (spot: Spot) => Point {
  const [cos, sin, lie, rise] = [Math.cos(yaw), Math.sin(yaw), Math.sin(pitch), Math.cos(pitch)]
  return ([x, y, z]) => {
    const [dx, dy, dz] = [x - centre[0], y - centre[1], z - centre[2]]
    return [
      middle[0] + (dx * cos + dy * sin) * scale,
      middle[1] - ((dy * cos - dx * sin) * lie + dz * rise) * scale,
    ]
  }
}

const nearestTurn = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle))
const viewerOf = ({ yaw }: Camera): Point => [Math.sin(yaw), -Math.cos(yaw)]
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1]

const areaOf = (points: readonly Point[]): number =>
  points.reduce((sum, [x, y], at) => {
    const next = points[(at + 1) % points.length]
    return sum + x * next[1] - next[0] * y
  }, 0) / 2

const anticlockwise = (points: readonly Point[]): readonly Point[] =>
  areaOf(points) < 0 ? [...points].reverse() : points

function thickened([a, b]: readonly Point[]): Point[] {
  const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const [x, y] = [((a[1] - b[1]) / size) * THIN, ((b[0] - a[0]) / size) * THIN]
  return [
    [a[0] - x, a[1] - y],
    [b[0] - x, b[1] - y],
    [b[0] + x, b[1] + y],
    [a[0] + x, a[1] + y],
  ]
}

export function blockOf({ points, base = 0, height = 0 }: PlanShape): Block {
  const footprint = anticlockwise(points.length === 2 ? thickened(points) : points)
  return { footprint, base, top: base + height }
}

export function facesOf({ footprint, base, top }: Block, camera: Camera): Face[] {
  const at = project(camera)
  const lid: Face = { points: footprint.map(([x, y]) => at([x, y, top])), shade: 0, towards: true }
  if (top - base < 0.001) return [lid]
  const viewer = viewerOf(camera)
  const light: Point = [-Math.cos(camera.yaw), -Math.sin(camera.yaw)]
  const sides = footprint.map((a, index): Face => {
    const b = footprint[(index + 1) % footprint.length]
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const out: Point = [(b[1] - a[1]) / size, (a[0] - b[0]) / size]
    return {
      points: [at([...a, base]), at([...b, base]), at([...b, top]), at([...a, top])],
      shade: 0.65 - 0.35 * dot(out, light),
      towards: dot(out, viewer) > 0,
    }
  })
  return [...sides, lid]
}

type Quad = readonly [Point, Point, Point, Point]

function quadsOf(points: readonly Point[]): Quad[] | null {
  if (points.length < 4 || points.length % 2 !== 0) return null
  if (points.length === 4) {
    const side = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1])
    const [a, b, c, d] = points
    return [side(a, b) >= side(b, c) ? [a, b, c, d] : [b, c, d, a]]
  }
  const last = points.length - 1
  return Array.from({ length: points.length / 2 - 1 }, (_, at): Quad => [
    points[at],
    points[at + 1],
    points[last - at - 1],
    points[last - at],
  ])
}

const between = (a: Point, b: Point, share: number): Point => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
]

interface Gap {
  from: number
  to: number
  base: number
  top: number
}

function gapsIn([a, b, c, d]: Quad, openings: readonly PlanShape[]): Gap[] {
  const [start, end] = [between(a, d, 0.5), between(b, c, 0.5)]
  const along: Point = [end[0] - start[0], end[1] - start[1]]
  const length = Math.hypot(...along)
  if (length === 0) return []
  const unit: Point = [along[0] / length, along[1] / length]
  const half = Math.abs(dot([d[0] - a[0], d[1] - a[1]], [-unit[1], unit[0]])) / 2
  return openings
    .flatMap(({ points, base = 0, height = 0 }) => {
      const spots = points.map(([x, y]): Point => [x - start[0], y - start[1]])
      const run = spots.map((spot) => dot(spot, unit) / length)
      const off = spots.reduce((sum, spot) => sum + dot(spot, [-unit[1], unit[0]]), 0) / spots.length
      const [from, to] = [Math.max(0, Math.min(...run)), Math.min(1, Math.max(...run))]
      const crosses = Math.abs(off) < half + 0.05 && (to - from) * length > 0.1
      return crosses ? [{ from, to, base, top: base + height }] : []
    })
    .sort((one, other) => one.from - other.from)
}

export function blocksOf(shape: PlanShape, openings: readonly PlanShape[]): Block[] {
  const whole = blockOf(shape)
  const quads = shape.type === 'Wall' && shape.closed ? quadsOf(shape.points) : null
  if (!quads) return [whole]
  const beside = openings.filter(({ base = 0, height = 0 }) => base < whole.top && base + height > whole.base)
  return quads.flatMap((quad) => {
    const [a, b, c, d] = quad
    const blocks: Block[] = []
    const add = (from: number, to: number, base: number, top: number): void => {
      if (to - from < 0.0001 || top - base < 0.01) return
      const footprint = [between(a, b, from), between(a, b, to), between(d, c, to), between(d, c, from)]
      blocks.push({ footprint: anticlockwise(footprint), base, top })
    }
    let reached = 0
    for (const { from, to, base, top } of gapsIn(quad, beside)) {
      if (to <= reached) continue
      const left = Math.max(from, reached)
      add(reached, left, whole.base, whole.top)
      add(left, to, whole.base, Math.min(base, whole.top))
      add(left, to, Math.max(top, whole.base), whole.top)
      reached = to
    }
    add(reached, 1, whole.base, whole.top)
    return blocks
  })
}

interface Placed<Item> {
  item: Item
  block: Block
  seen: ReturnType<typeof boxOf>
  depth: number
}

const isSeenApart = (a: Placed<unknown>, b: Placed<unknown>): boolean =>
  a.seen.right <= b.seen.left || b.seen.right <= a.seen.left || a.seen.top <= b.seen.bottom || b.seen.top <= a.seen.bottom

function reachOf(points: readonly Point[], axis: Point): readonly [number, number] {
  let [low, high] = [Infinity, -Infinity]
  for (const point of points) {
    const at = dot(point, axis)
    low = Math.min(low, at)
    high = Math.max(high, at)
  }
  return [low, high]
}

function inFront(a: Placed<unknown>, b: Placed<unknown>, viewer: Point): number {
  let [widest, front] = [-Infinity, 0]
  for (const { footprint } of [a.block, b.block]) {
    footprint.forEach((from, index) => {
      const to = footprint[(index + 1) % footprint.length]
      const size = Math.hypot(to[0] - from[0], to[1] - from[1])
      if (size === 0) return
      const axis: Point = [(to[1] - from[1]) / size, (from[0] - to[0]) / size]
      const [one, other] = [reachOf(a.block.footprint, axis), reachOf(b.block.footprint, axis)]
      const facing = dot(axis, viewer)
      for (const [gap, side] of [
        [one[0] - other[1], facing],
        [other[0] - one[1], -facing],
      ]) {
        if (gap > widest + 0.001 && Math.abs(side) > 0.001) [widest, front] = [gap, side]
      }
    })
  }
  const higher = a.block.base >= b.block.top - 0.01 ? 1 : b.block.base >= a.block.top - 0.01 ? -1 : 0
  if (widest < -0.05 && higher !== 0) return higher
  return front !== 0 ? front : a.depth - b.depth
}

export function backToFront<Item extends { block: Block }>(items: readonly Item[], camera: Camera): Item[] {
  const viewer = viewerOf(camera)
  const at = project(camera)
  const placed = items
    .map((item): Placed<Item> => {
      const { footprint, base, top } = item.block
      const seen = boxOf(footprint.flatMap(([x, y]) => [at([x, y, base]), at([x, y, top])]))
      const centre = footprint.reduce((sum, point) => sum + dot(point, viewer), 0) / footprint.length
      return { item, block: item.block, seen, depth: centre + (base + top) / 2 }
    })
    .sort((a, b) => a.depth - b.depth)
  const behind = placed.map((): number[] => [])
  placed.forEach((one, index) => {
    for (let other = index + 1; other < placed.length; other++) {
      if (isSeenApart(one, placed[other])) continue
      if (inFront(one, placed[other], viewer) > 0) behind[index].push(other)
      else behind[other].push(index)
    }
  })
  const done = new Uint8Array(placed.length)
  const order: Item[] = []
  const visit = (index: number): void => {
    if (done[index]) return
    done[index] = 1
    behind[index].forEach(visit)
    order.push(placed[index].item)
  }
  placed.forEach((_, index) => visit(index))
  return order
}

export function outlineIn(shape: PlanShape, camera: Camera): readonly Point[] {
  const at = project(camera)
  const { footprint, base, top } = blockOf(shape)
  if (top - base < 0.001 || shape.type === 'Slab') return footprint.map(([x, y]) => at([x, y, top]))
  return hullOf(footprint.flatMap(([x, y]) => [at([x, y, base]), at([x, y, top])]))
}

const SAMPLES: readonly (readonly [number, number])[] = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]]

export function hiddenOnes<Item extends { block: Block; pale: boolean }>(painted: readonly Item[], camera: Camera): Item[] {
  const at = project(camera)
  const hulls = painted.map(({ block: { footprint, base, top } }) => hullOf(footprint.flatMap(([x, y]) => [at([x, y, base]), at([x, y, top])])))
  return painted.filter(({ block, pale }, index) => {
    if (!pale) return false
    const face = facesOf(block, camera).filter(({ towards }) => towards).reduce((widest, one) => (Math.abs(areaOf(one.points)) > Math.abs(areaOf(widest.points)) ? one : widest))
    const [a, b, c, d] = face.points
    if (!d) return false
    const spots = SAMPLES.map(([along, up]) => between(between(a, b, along), between(d, c, along), up))
    const over = hulls.slice(index + 1).filter((_, later) => !painted[index + 1 + later].pale)
    return spots.filter((spot) => over.some((hull) => distanceTo(hull, spot) === 0)).length > SAMPLES.length / 2
  })
}

function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (ordered: readonly Point[]): Point[] => {
    const kept: Point[] = []
    for (const point of ordered) {
      while (kept.length > 1 && turnOf(kept[kept.length - 2], kept[kept.length - 1], point) <= 0) kept.pop()
      kept.push(point)
    }
    return kept.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

const turnOf = (a: Point, b: Point, c: Point): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

export interface Stage {
  corners: readonly Spot[]
  centre: Spot
}

export function stageOf({ shapes, below = [], height = 3 }: StoryPlan): Stage {
  const built = shapes.filter(isUpright)
  const told = shapes.filter(({ role }) => role !== 'context')
  const own = (built.length > 0 ? [...built, ...told] : shapes).flatMap(({ points }) => points)
  const { left, right, bottom, top } = boxOf(own)
  const corners = [
    ...own.flatMap(([x, y]): Spot[] => [[x, y, 0], [x, y, height]]),
    ...told.flatMap(({ points, base = 0 }) => (base < 0 ? points.map(([x, y]): Spot => [x, y, base]) : [])),
    ...below.flatMap(({ base, outlines }) => outlines.flat().map(([x, y]): Spot => [x, y, base])),
  ]
  return { corners, centre: [(left + right) / 2, (bottom + top) / 2, 0] }
}

/** A street or a garden that only passes the building would be cut off at the edge of the picture. */
export function carries({ points }: PlanShape, { corners }: Stage): boolean {
  const [floor, stage] = [boxOf(points), boxOf(corners.map(([x, y]): Point => [x, y]))]
  const slack = 1
  return (
    floor.left > stage.left - slack &&
    floor.right < stage.right + slack &&
    floor.bottom > stage.bottom - slack &&
    floor.top < stage.top + slack
  )
}

export function cameraAt(stage: Stage, yaw: number, zoom = 1, height?: number): { camera: Camera; height: number } {
  const loose: Camera = { yaw, pitch: PITCH, scale: 1, centre: stage.centre, middle: [0, 0] }
  const box = boxOf(stage.corners.map(project(loose)))
  const room = height ?? HEIGHT * zoom
  const [wide, tall] = [Math.max(box.right - box.left, 0.1), Math.max(box.top - box.bottom, 0.1)]
  const scale = Math.min((WIDTH * zoom - 2 * MARGIN) / wide, (room - 2 * MARGIN) / tall)
  const page = height ?? tall * scale + 2 * MARGIN
  const middle: Point = [
    (WIDTH * zoom) / 2 - ((box.left + box.right) / 2) * scale,
    page / 2 - ((box.bottom + box.top) / 2) * scale,
  ]
  return { camera: { ...loose, scale, middle }, height: page }
}

export const planCamera = ({ centre }: Stage, frame: Frame, yaw: number): Camera => ({
  yaw: yaw - nearestTurn(yaw),
  pitch: QUARTER,
  scale: frame.scale,
  centre,
  middle: frame.at([centre[0], centre[1]]),
})

const mixed = (a: number, b: number, share: number): number => a + (b - a) * share

export const cameraBetween = (a: Camera, b: Camera, share: number): Camera => ({
  yaw: mixed(a.yaw, b.yaw, share),
  pitch: mixed(a.pitch, b.pitch, share),
  scale: mixed(a.scale, b.scale, share),
  centre: b.centre,
  middle: between(a.middle, b.middle, share),
})

export function bestYaw({ shapes }: StoryPlan, { centre }: Stage): number {
  const sides = shapes.filter(isUpright).flatMap((shape) => {
    const { footprint } = blockOf(shape)
    return footprint.map((a, index) => {
      const b = footprint[(index + 1) % footprint.length]
      return { a, along: [b[0] - a[0], b[1] - a[1]] as Point, told: shape.role !== 'context' }
    })
  })
  const longest = sides.reduce<Point>((best, { along }) => (Math.hypot(...along) > Math.hypot(...best) ? along : best), [1, 0])
  const lies = Math.atan2(longest[1], longest[0]) % QUARTER
  const square = lies > QUARTER / 2 ? lies - QUARTER : lies < -QUARTER / 2 ? lies + QUARTER : lies
  const seen = (yaw: number): number => {
    const viewer: Point = [Math.sin(yaw), -Math.cos(yaw)]
    return sides.reduce((sum, { a, along, told }) => {
      const out: Point = [along[1], -along[0]]
      const outside = dot(out, [a[0] - centre[0], a[1] - centre[1]]) > 0
      return told && outside ? sum + Math.max(0, dot(out, viewer)) : sum
    }, 0)
  }
  const views = [0, 1, -1, 2].map((turn) => nearestTurn(square - CORNER_ON + turn * QUARTER))
  return views.reduce((best, yaw) => (seen(yaw) > seen(best) * CLEARLY_MORE ? yaw : best))
}

const MOST_IN_ONE_PICTURE = 800

export function allStoriesOf(plans: readonly StoryPlan[], isTold: (shape: PlanShape) => boolean): StoryPlan | null {
  const placed = plans
    .flatMap((plan) => (plan.elevation !== undefined && plan.shapes.length > 0 ? [{ ...plan, elevation: plan.elevation }] : []))
    .sort((a, b) => a.elevation - b.elevation)
  const highest = placed.at(-1)
  if (!highest || placed.length < 2) return null
  const shapes = placed.flatMap(({ elevation, shapes: here }) => {
    const openings = here.some((shape) => isTold(shape) && shape.type === 'Wall')
    return here
      .filter((shape) => isTold(shape) || (openings && isOpening(shape) && isUpright(shape)))
      .map((shape) => ({ ...shape, base: (shape.base ?? 0) + elevation - highest.elevation }))
  })
  const told = shapes.filter(isTold)
  if (!told.some(isUpright) || told.length > MOST_IN_ONE_PICTURE) return null
  return { ...highest, story: null, storyName: null, shapes }
}

export interface Room {
  flat: number
  tall: number
}

export function roomOf(plans: readonly StoryPlan[]): Room {
  const flats = plans.map((plan) => frameOf(plan.shapes)?.height ?? 0)
  const talls = plans.filter(hasHeights).map((plan) => {
    const stage = stageOf(plan)
    return cameraAt(stage, bestYaw(plan, stage)).height
  })
  return { flat: Math.max(0, ...flats), tall: Math.max(0, ...flats, ...talls) }
}
