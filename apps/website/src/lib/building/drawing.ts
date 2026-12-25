import { backToFront, shape, type Segment, type Shaped, type Solid, type Vec3 } from './solids'

export type Flat = readonly [x: number, y: number]

export interface Camera {
  /** Turn around the vertical axis and tilt, in degrees. A tilt of 90 is the plan, 0 the elevation. */
  yaw: number
  pitch: number
  /** The point of the building in the middle of the picture. */
  x: number
  y: number
  z: number
  /** Metres from the left to the right edge of the picture. */
  across: number
}

/** Everything about a drawing that can move. */
export interface Pose extends Camera {
  /** The horizontal cut takes away what is above this height, the vertical one what is in front of this depth. */
  cutZ: number
  cutY: number
  /** 0 is the plan state before, 1 the one after. */
  revision: number
  /** Metres between the storeys when the model is taken apart. */
  apart: number
  /** Metres added to the clear height of the storey `tallLevel`. */
  taller: number
  /** The storey looked at on its own, by how much. */
  alone: number
  aloneLevel: number
}

export interface Colours {
  paper: string
  shade: string
  dark: string
  ink: string
  soft: string
  faint: string
  mark: string
  markSoft: string
  ground: string
}

export interface Line {
  points: readonly Flat[]
  colour: keyof Colours
  width: number
  dash?: readonly number[]
  alpha?: number
}

/** Lines lying on the floor of a storey, under its walls. */
export interface FloorLine extends Line {
  level: number
  /** A line only the later plan state has. */
  only?: 'after'
}

export interface Pen {
  fill(points: readonly Flat[], colour: string, alpha: number): void
  lines(paths: readonly (readonly Flat[])[], colour: string, width: number, dash: readonly number[], alpha: number): void
}

export interface Tree {
  at: Vec3
  radius: number
}

/** A figure for scale, standing in the picture of a section. */
export interface Person {
  at: Vec3
  level: number
  tall: number
}

export interface Building {
  solids: readonly Solid[]
  floors: readonly number[]
  tallLevel: number
  trees: readonly Tree[]
  people?: readonly Person[]
  lines: readonly FloorLine[]
}

export interface Extras {
  floorLines?: readonly FloorLine[]
  /** How far a named part is lifted, in metres. */
  lifted?: ReadonlyMap<string, number>
  /** How strongly a named part is marked, 0 to 1. */
  marked?: ReadonlyMap<string, number>
}

const RAD = Math.PI / 180
const FLAT = 1e-3

export interface Projection {
  /** The picture's coordinates of a point, in metres from the picture's middle. */
  (point: Vec3): Flat
}

export function projection({ yaw, pitch, x, y, z }: Camera): Projection {
  const [cosYaw, sinYaw, cosPitch, sinPitch] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD), Math.cos(pitch * RAD), Math.sin(pitch * RAD)]
  return ([px, py, pz]) => {
    const [dx, dy] = [px - x, py - y]
    return [dx * cosYaw - dy * sinYaw, -((dx * sinYaw + dy * cosYaw) * sinPitch + (pz - z) * cosPitch)]
  }
}

const mix = (from: number, to: number, share: number): number => from + (to - from) * share
const clamp = (value: number, from: number, to: number): number => Math.min(to, Math.max(from, value))

export interface Drawing {
  building: Building
  /** Where a height of the building stands in this pose: storeys apart, one of them taller. */
  heightAt(z: number, level: number, pose: Pose): number
  draw(pen: Pen, pose: Pose, colours: Colours, metre: number, extras?: Extras): void
}

/** Half the outline of a standing figure, from the feet up, as shares of its height. */
const FIGURE: readonly Flat[] = [
  [0.012, 0], [0.075, 0], [0.07, 0.03], [0.062, 0.26], [0.085, 0.47], [0.1, 0.5], [0.112, 0.62], [0.118, 0.76], [0.09, 0.815], [0.032, 0.84], [0.03, 0.865],
]
const HEAD = { middle: 0.93, radius: 0.066 }
/** A section looks level: beyond this tilt, figures are left out. */
const LEVEL_LOOK = 12

const TREE_ARMS: readonly Vec3[] = Array.from({ length: 26 }, (_, i) => {
  const z = 1 - (2 * (i + 0.5)) / 26
  const turn = i * 2.399963
  const flat = Math.sqrt(1 - z * z)
  return [Math.cos(turn) * flat, Math.sin(turn) * flat, z]
})

export function drawingOf(building: Building): Drawing {
  const parts = shape(building.solids)
  const orders = new Map<number, number[]>()
  const orderFor = (towardsX: number, towardsY: number): number[] => {
    const key = towardsX * 2 + towardsY
    const known = orders.get(key)
    if (known) return known
    const found = backToFront(building.solids, towardsX, towardsY)
    orders.set(key, found)
    return found
  }
  const lintel = building.floors[building.tallLevel] + 2.2

  const heightAt = (z: number, level: number, { apart, taller }: Pose): number =>
    z + level * apart + taller * clamp((z - lintel) / 0.3, 0, 1)

  const draw = (pen: Pen, pose: Pose, colours: Colours, metre: number, { floorLines = [], lifted, marked }: Extras = {}): void => {
    const at = projection(pose)
    const [sinYaw, cosYaw] = [Math.sin(pose.yaw * RAD), Math.cos(pose.yaw * RAD)]
    const towardsX = -sinYaw >= 0 ? 1 : -1
    const towardsY = -cosYaw > 0 ? 1 : -1
    const tilt = Math.sin(pose.pitch * RAD)
    const upright = Math.cos(pose.pitch * RAD)

    const strokeOf = (level: number): { colour: string; alpha: number } =>
      ({ colour: colours.ink, alpha: pose.alone > 0 && level !== pose.aloneLevel ? mix(1, 0.16, pose.alone) : 1 })

    const drawFloorLines = (level: number, floor: number, alpha: number): void => {
      for (const line of [...building.lines, ...floorLines]) {
        if (line.level !== level || (line.only && pose.revision <= FLAT)) continue
        pen.lines([line.points.map(([x, y]) => at([x, y, floor]))], colours[line.colour], line.width, line.dash ?? [], (line.alpha ?? 1) * alpha * (line.only ? pose.revision : 1))
      }
    }

    const drawTree = ({ at: foot, radius }: Tree): void => {
      if (foot[1] < pose.cutY) return
      const crown: Vec3 = [foot[0], foot[1], foot[2] + radius * 1.9]
      const [cx, cy] = at(crown)
      const ring = Array.from({ length: 33 }, (_, i): Flat => [cx + Math.cos((i * Math.PI) / 16) * radius, cy + Math.sin((i * Math.PI) / 16) * radius])
      pen.lines([[at(foot), at(crown)]], colours.soft, 1.25, [], 1)
      pen.fill(ring, colours.ground, 0.72)
      pen.lines([ring], colours.faint, 1, [], 1)
      pen.lines(TREE_ARMS.map(([x, y, z]) => [
        at([crown[0] + x * radius * 0.25, crown[1] + y * radius * 0.25, crown[2] + z * radius * 0.25]),
        at([crown[0] + x * radius * 0.86, crown[1] + y * radius * 0.86, crown[2] + z * radius * 0.86]),
      ]), colours.faint, 1, [], 0.8)
    }

    const depthOf = ([x, y]: Vec3): number => -x * sinYaw - y * cosYaw
    const middle = building.solids.length ? depthOf([19.5, 6, 0]) : 0
    const trees = [...building.trees].sort((a, b) => depthOf(a.at) - depthOf(b.at))
    trees.filter((tree) => depthOf(tree.at) < middle).forEach(drawTree)

    for (const index of orderFor(towardsX, towardsY)) drawSolid(parts[index])

    trees.filter((tree) => depthOf(tree.at) >= middle).forEach(drawTree)
    for (const { at: foot, level, tall } of building.people ?? []) {
      if (pose.pitch > LEVEL_LOOK || foot[1] < pose.cutY) continue
      const [x, y] = at([foot[0], foot[1], heightAt(foot[2], level, pose)])
      const seen = 1 - pose.pitch / LEVEL_LOOK
      const outline = [...FIGURE.map(([a, h]): Flat => [x + a * tall, y - h * tall]), ...[...FIGURE].reverse().map(([a, h]): Flat => [x - a * tall, y - h * tall])]
      const head = Array.from({ length: 25 }, (_, i): Flat => [x + Math.cos((i * Math.PI) / 12) * HEAD.radius * tall, y - (HEAD.middle + Math.sin((i * Math.PI) / 12) * HEAD.radius) * tall])
      for (const shape of [outline, head]) {
        pen.fill(shape, colours.paper, seen)
        pen.lines([[...shape, shape[0]]], colours.ink, 1, [], seen)
      }
    }

    function drawSolid({ solid, edges }: Shaped): void {
      const { material, level, only, id } = solid
      if (solid.z0 >= pose.cutZ - FLAT || solid.y1 <= pose.cutY + FLAT) return
      const present = only === 'after' ? pose.revision : only === 'before' ? 1 - pose.revision : 1
      if (present <= FLAT) return
      const lift = (id && lifted?.get(id)) || 0
      const mark = (id && marked?.get(id)) || 0
      const [y0, y1] = [Math.max(solid.y0, pose.cutY), solid.y1]
      const topBefore = Math.min(solid.z1, pose.cutZ)
      const grown = (z: number): number => solid.z0 + (Math.min(z, topBefore) - solid.z0) * present
      const height = (z: number): number => heightAt(grown(z), level, pose) + lift
      const [low, high] = [height(solid.z0), height(topBefore)]
      const { alpha } = strokeOf(level)
      const cutTop = (material === 'wall' && !solid.low) || (material === 'slab' && solid.z1 > pose.cutZ + FLAT)
      const cutFront = solid.y0 < pose.cutY - FLAT && (material === 'wall' || material === 'slab')
      const poche = mark > 0.5 ? colours.mark : colours.ink
      const line = mark > 0.5 ? colours.mark : material === 'furniture' ? colours.soft : colours.ink
      const width = material === 'furniture' || material === 'glass' ? 0.75 : 1
      const see = material === 'glass' ? 0.35 : 1

      const place = ([x, y, z]: Vec3): Flat => at([x, Math.max(y, y0), height(z)])
      const face = (corners: readonly Vec3[], colour: string, segments: readonly Segment[], solidInk: boolean): void => {
        const points = corners.map(([x, y, z]) => at([x, y, z]))
        if (solidInk) {
          pen.fill(points, colours.paper, 1)
          pen.fill(points, poche, alpha)
          pen.lines([[...points, points[0]]], poche, 0.75, [], alpha)
          return
        }
        pen.fill(points, colour, see)
        pen.lines(segments.map(([a, b]) => [place(a), place(b)]), line, width, [], alpha)
      }

      const [x0, x1] = [solid.x0, solid.x1]
      if (upright > FLAT && high - low > FLAT) {
        const seenX = -sinYaw * towardsX > FLAT
        const seenY = Math.abs(cosYaw) > FLAT
        const courses = (solid.courses ?? []).filter((z) => z < topBefore).map(height)
        if (seenX) {
          const x = towardsX > 0 ? x1 : x0
          face([[x, y0, low], [x, y1, low], [x, y1, high], [x, y0, high]], mark > 0.5 ? colours.markSoft : colours.dark, towardsX > 0 ? edges.east : edges.west, false)
          if (courses.length) pen.lines(courses.map((z) => [at([x, y0, z]), at([x, y1, z])]), colours.soft, 0.5, [], alpha * 0.7)
        }
        if (seenY) {
          const y = towardsY > 0 ? y1 : y0
          face([[x0, y, low], [x1, y, low], [x1, y, high], [x0, y, high]], mark > 0.5 ? colours.markSoft : colours.shade, towardsY > 0 ? edges.north : edges.south, towardsY < 0 && cutFront)
          if (courses.length) pen.lines(courses.map((z) => [at([x0, y, z]), at([x1, y, z])]), colours.soft, 0.5, [], alpha * 0.7)
        }
      }
      if (tilt > FLAT) {
        face([[x0, y0, high], [x1, y0, high], [x1, y1, high], [x0, y1, high]], mark > 0.5 && material !== 'wall' ? colours.markSoft : colours.paper, edges.top, cutTop)
        if (solid.print) pen.lines(solid.print.map(([ax, ay, bx, by]) => [at([x0 + ax, solid.y0 + ay, high]), at([x0 + bx, solid.y0 + by, high])]), mark > 0.5 ? colours.mark : colours.soft, metre > 26 ? 1 : 0.6, [], alpha)
        if (material === 'slab' && solid.id === `floor-${level}`) drawFloorLines(level, high, alpha)
      }
    }
  }

  return { building, heightAt, draw }
}
