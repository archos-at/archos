export type Vec3 = readonly [x: number, y: number, z: number]
export type Material = 'wall' | 'slab' | 'glass' | 'furniture' | 'paper'

export interface Box {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
}

export interface Solid extends Box {
  material: Material
  level: number
  /** A part only one of the two plan states has. */
  only?: 'before' | 'after'
  /** The name a scene addresses this part by. */
  id?: string
  /** Heights at which a line runs around the solid: the sheets of a stack, the boards of a cladding. */
  courses?: readonly number[]
  /** A wall that ends below the cut, under a window: seen from above, not cut. */
  low?: boolean
  /** Lines printed on the top face, in metres from its corner x0, y0. */
  print?: readonly (readonly [ax: number, ay: number, bx: number, by: number])[]
}

export type Segment = readonly [Vec3, Vec3]

export interface Shaped {
  solid: Solid
  /** Outlines of the five faces a viewer above the ground can see, without the seams between solids of one material. */
  edges: { top: Segment[]; west: Segment[]; east: Segment[]; south: Segment[]; north: Segment[] }
}

const NEAR = 1e-3
const inside = (value: number, from: number, to: number): boolean => value > from + NEAR / 2 && value < to - NEAR / 2
const holds = (box: Box, [x, y, z]: Vec3): boolean => inside(x, box.x0, box.x1) && inside(y, box.y0, box.y1) && inside(z, box.z0, box.z1)
const joins = (a: Solid, b: Solid): boolean => a.material === b.material && a.only === b.only && a.level === b.level && a.low === b.low

const along = ([ax, ay, az]: Vec3, [bx, by, bz]: Vec3, share: number): Vec3 =>
  [ax + (bx - ax) * share, ay + (by - ay) * share, az + (bz - az) * share]

const touches = (a: Box, b: Box): boolean =>
  a.x0 <= b.x1 + NEAR && b.x0 <= a.x1 + NEAR && a.y0 <= b.y1 + NEAR && b.y0 <= a.y1 + NEAR && a.z0 <= b.z1 + NEAR && b.z0 <= a.z1 + NEAR

/** The parts of an edge where the face really ends: where a neighbour carries the same plane on, there is no line. */
function visibleParts(from: Vec3, to: Vec3, out: Vec3, normal: Vec3, neighbours: readonly Solid[]): Segment[] {
  const axis = [0, 1, 2].find((i) => Math.abs(to[i] - from[i]) > NEAR)
  if (axis === undefined) return []
  const length = to[axis] - from[axis]
  const stops = [0, 1]
  for (const { x0, y0, z0, x1, y1, z1 } of neighbours) {
    for (const value of [[x0, x1], [y0, y1], [z0, z1]][axis]) {
      const share = (value - from[axis]) / length
      if (share > 0 && share < 1) stops.push(share)
    }
  }
  stops.sort((a, b) => a - b)
  const parts: Segment[] = []
  for (let i = 1; i < stops.length; i += 1) {
    if (stops[i] - stops[i - 1] < NEAR) continue
    const middle = along(from, to, (stops[i] + stops[i - 1]) / 2)
    const beyond = (side: number): Vec3 =>
      [0, 1, 2].map((k) => middle[k] + (out[k] + normal[k] * side) * NEAR) as unknown as Vec3
    const carriedOn = neighbours.some((box) => holds(box, beyond(-1))) && !neighbours.some((box) => holds(box, beyond(1)))
    if (!carriedOn) parts.push([along(from, to, stops[i - 1]), along(from, to, stops[i])])
  }
  return parts
}

export function shape(solids: readonly Solid[]): Shaped[] {
  return solids.map((solid) => {
    const { x0, y0, z0, x1, y1, z1 } = solid
    const neighbours = solids.filter((other) => other !== solid && joins(solid, other) && touches(solid, other))
    const side = (normal: Vec3, corners: readonly Vec3[]): Segment[] =>
      corners.flatMap((from, i) => {
        const to = corners[(i + 1) % corners.length]
        const across = corners[(i + 2) % corners.length]
        const out = [0, 1, 2].map((k) => Math.sign(to[k] - across[k])) as unknown as Vec3
        return visibleParts(from, to, out, normal, neighbours)
      })
    return {
      solid,
      edges: {
        top: side([0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        west: side([-1, 0, 0], [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]),
        east: side([1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
        south: side([0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
        north: side([0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]),
      },
    }
  })
}

const order = (a0: number, a1: number, b0: number, b1: number, towards: number): number => {
  if (a1 <= b0 + NEAR) return towards
  if (b1 <= a0 + NEAR) return -towards
  return 0
}

/** Whether `a` can hide `b` (1), be hidden by it (-1) or neither, seen from above and from the side the signs name. */
export function covers(a: Box, b: Box, towardsX: number, towardsY: number): number {
  const apart = [
    order(b.x0, b.x1, a.x0, a.x1, towardsX),
    order(b.y0, b.y1, a.y0, a.y1, towardsY),
    order(b.z0, b.z1, a.z0, a.z1, 1),
  ].filter((side) => side !== 0)
  if (apart.length === 0 || apart.some((side) => side !== apart[0])) return 0
  return apart[0]
}

/** The order to draw solids in, from the back to the front, for a viewer above them. */
export function backToFront(solids: readonly Box[], towardsX: number, towardsY: number): number[] {
  const behind: number[][] = solids.map(() => [])
  for (let a = 0; a < solids.length; a += 1) {
    for (let b = a + 1; b < solids.length; b += 1) {
      const side = covers(solids[a], solids[b], towardsX, towardsY)
      if (side > 0) behind[a].push(b)
      else if (side < 0) behind[b].push(a)
    }
  }
  const drawn: number[] = []
  const seen = new Uint8Array(solids.length)
  const visit = (at: number): void => {
    if (seen[at]) return
    seen[at] = 1
    behind[at].forEach(visit)
    drawn.push(at)
  }
  solids.forEach((_, at) => visit(at))
  return drawn
}
