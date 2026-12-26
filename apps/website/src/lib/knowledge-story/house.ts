import type { Vec } from './space'
import { arc, edges, FINE, HEAVY, LINE, stroke, type Ink, type Stroke } from './stroke'

export interface Face {
  corners: Vec[]
  shade: number
}

export interface Part {
  faces: Face[]
  strokes: Stroke[]
}

export interface Block {
  x: readonly [number, number]
  y: readonly [number, number]
  z: readonly [number, number]
}

export const SITE = { x: [-4, 18], z: [-3, 12.5] } as const
export const GROUND_FLOOR: Block = { x: [0, 10.5], y: [0, 2.9], z: [1.6, 7.6] }
export const UPPER_FLOOR: Block = { x: [3.4, 14], y: [2.9, 6], z: [0, 5.8] }
export const TERRACE: Block = { x: [0, 12.6], y: [0, 0.22], z: [7.6, 10.2] }

export const COLUMNS = { x: 13.5, z: [0.4, 5.2], wide: 0.22 } as const
export const GLAZING = { south: [0.7, 7.7], door: [8.5, 9.7], east: [2.6, 5.4] } as const

export interface Tree {
  x: number
  z: number
  high: number
  reach: number
}
const BEHIND: readonly Tree[] = [{ x: -1.9, z: 0.2, high: 6.4, reach: 1.7 }, { x: -2.3, z: 4.7, high: 5, reach: 1.2 }]
const IN_FRONT: readonly Tree[] = [{ x: 16.3, z: 2.4, high: 4.6, reach: 1.2 }, { x: -2.2, z: 9.8, high: 3.6, reach: 1 }]
export const TREES = [...BEHIND, ...IN_FRONT]

const LIT = 0
const ROOF = 0.025
const SHADED = 0.11
const GLASS = 0.17

const south = (z: number, x0: number, y0: number, x1: number, y1: number): Vec[] => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]
const east = (x: number, z0: number, y0: number, z1: number, y1: number): Vec[] => [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]]
const level = (y: number, x0: number, z0: number, x1: number, z1: number): Vec[] => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]
const across = (count: number, from: number, to: number, place: (at: number) => [Vec, Vec], ink: Ink): Stroke[] =>
  Array.from({ length: count }, (_, i) => stroke(place(from + ((to - from) * i) / Math.max(1, count - 1)), ink))

function block({ x: [x0, x1], y: [y0, y1], z: [z0, z1] }: Block, ink = HEAVY): Part {
  return {
    faces: [
      { corners: level(y1, x0, z0, x1, z1), shade: ROOF },
      { corners: south(z1, x0, y0, x1, y1), shade: LIT },
      { corners: east(x1, z0, y0, z1, y1), shade: SHADED },
    ],
    strokes: [
      ...edges(south(z1, x0, y0, x1, y1), ink),
      stroke([[x1, y0, z1], [x1, y0, z0]], ink),
      stroke([[x1, y0, z0], [x1, y1, z0]], ink),
      stroke([[x1, y1, z0], [x1, y1, z1]], ink),
      stroke([[x0, y1, z0], [x1, y1, z0]], ink),
      stroke([[x0, y1, z0], [x0, y1, z1]], ink),
    ],
  }
}

const joined = (...parts: Part[]): Part => ({ faces: parts.flatMap((part) => part.faces), strokes: parts.flatMap((part) => part.strokes) })

function pane(corners: Vec[], ink = LINE): Part {
  return { faces: [{ corners, shade: GLASS }], strokes: edges(corners, ink) }
}

type Plan = readonly [x: number, z: number]
const SUN = { x: 0.95, z: -0.5 }

function shadowOf({ x, y, z }: Block): Plan[] {
  const corners = x.flatMap((cx) => z.flatMap((cz) => y.map((cy): Plan => [cx + SUN.x * cy, cz + SUN.z * cy])))
  corners.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const side = (points: Plan[]): Plan[] => {
    const hull: Plan[] = []
    for (const p of points) {
      while (hull.length > 1) {
        const [a, b] = hull.slice(-2)
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        hull.pop()
      }
      hull.push(p)
    }
    return hull.slice(0, -1)
  }
  return [...side(corners), ...side([...corners].reverse())]
}

function inside(shape: Plan[], c: number): [number, number] | undefined {
  const cuts = shape.flatMap(([ax, az], i) => {
    const [bx, bz] = shape[(i + 1) % shape.length]
    const [da, db] = [ax + az - c, bx + bz - c]
    return da * db < 0 ? [ax + ((bx - ax) * da) / (da - db)] : []
  })
  return cuts.length > 1 ? [Math.min(...cuts), Math.max(...cuts)] : undefined
}

function hatchedShadow(): Stroke[] {
  const shapes = [shadowOf(GROUND_FLOOR), shadowOf(UPPER_FLOOR)]
  const lines: Stroke[] = []
  for (let c = 0; c < 34; c += 0.5) {
    const runs: [number, number][] = []
    for (const run of shapes.flatMap((shape) => [inside(shape, c) ?? []].filter((cut): cut is [number, number] => cut.length === 2)).sort((a, b) => a[0] - b[0])) {
      const before = runs.at(-1)
      if (before && run[0] <= before[1]) before[1] = Math.max(before[1], run[1])
      else runs.push(run)
    }
    for (const run of runs) {
      const [from, to] = [Math.max(run[0], c - SITE.z[1]), Math.min(run[1], SITE.x[1], c - SITE.z[0])]
      if (to - from > 0.3) lines.push(stroke([[from, 0, c - from], [to, 0, c - to]], FINE))
    }
  }
  return lines
}

function tree({ x, z, high, reach: wide }: Tree): Part {
  const rings = 7
  const crown = Array.from({ length: rings }, (_, i) => {
    const t = (i + 0.5) / rings
    const reach = wide * Math.sin(Math.PI * t ** 0.8)
    const y = high * (0.3 + 0.7 * t)
    return stroke(arc(0, Math.PI * 2, (a) => [x + Math.cos(a) * reach, y, z + Math.sin(a) * reach]), i % 3 === 0 ? LINE : FINE)
  })
  return { faces: [], strokes: [stroke([[x, 0, z], [x, high * 0.92, z]], LINE), ...crown] }
}

function person(x: number, z: number, y = 0): Part {
  const head = arc(0, Math.PI * 2, (a) => [x + Math.cos(a) * 0.13, y + 1.62 + Math.sin(a) * 0.13, z])
  const body: Vec[] = [[x - 0.14, y, z], [x - 0.04, y + 0.85, z], [x - 0.2, y + 1.38, z], [x + 0.2, y + 1.38, z], [x + 0.08, y + 0.85, z], [x + 0.18, y, z]]
  return { faces: [], strokes: [stroke(head), ...body.slice(1).map((to, i) => stroke([body[i], to]))] }
}

function lowerFloor(): Part {
  const { x: [x0, x1], y: [, top], z: [z0, z1] } = GROUND_FLOOR
  const glazed = pane(south(z1, GLAZING.south[0], 0.22, GLAZING.south[1], 2.5))
  const mullions = across(6, 1.7, 6.7, (x) => [[x, 0.22, z1], [x, 2.5, z1]], LINE)
  const door = pane(south(z1, GLAZING.door[0], 0.22, GLAZING.door[1], 2.5))
  const side = pane(east(x1, GLAZING.east[0], 0.9, GLAZING.east[1], 2.4))
  const middle = stroke([[x1, 0.9, 4], [x1, 2.4, 4]], LINE)
  const curb = edges(level(top + 0.02, x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3), FINE)
  return joined(block(GROUND_FLOOR), glazed, door, side, { faces: [], strokes: [...mullions, middle, ...curb] })
}

function upperFloor(): Part {
  const { x: [x0, x1], y: [y0, y1], z: [z0, z1] } = UPPER_FLOOR
  const loggia = pane(south(z1, 9.2, y0 + 0.5, 13.4, y1 - 0.5))
  const window = pane(east(x1, 1.2, y0 + 0.5, 4.9, y1 - 0.5))
  const slats = across(24, x0 + 0.35, 8.8, (x) => [[x, y0 + 0.28, z1], [x, y1 - 0.3, z1]], FINE)
  const mullions = across(2, 10.6, 12, (x) => [[x, y0 + 0.5, z1], [x, y1 - 0.5, z1]], LINE)
  const bars = across(2, 2.43, 3.67, (z) => [[x1, y0 + 0.5, z], [x1, y1 - 0.5, z]], LINE)
  const curb = edges(level(y1 + 0.01, x0 + 0.35, z0 + 0.35, x1 - 0.35, z1 - 0.35), FINE)
  const light = block({ x: [5, 7.4], y: [y1, y1 + 0.4], z: [1.6, 3.4] }, LINE)
  const second = block({ x: [9, 11.4], y: [y1, y1 + 0.4], z: [1.6, 3.4] }, LINE)
  return joined(block(UPPER_FLOOR), loggia, window, { faces: [], strokes: [...slats, ...mullions, ...bars, ...curb] }, light, second)
}

function terrace(): Part {
  const { x: [x0, x1], y: [, y], z: [z0, z1] } = TERRACE
  const boards = across(9, z0 + 0.28, z1 - 0.28, (z) => [[x0, y, z], [x1, y, z]], FINE)
  const step = block({ x: [3, 7], y: [0, 0.11], z: [z1, z1 + 0.5] }, LINE)
  return joined(block(TERRACE, LINE), { faces: [], strokes: boards }, step)
}

function railing(): Part {
  const y = GROUND_FLOOR.y[1]
  const z = GROUND_FLOOR.z[1] - 0.12
  const posts = across(12, 0.15, 10.35, (x) => [[x, y, z], [x, y + 0.95, z]], FINE)
  return { faces: [], strokes: [stroke([[0.15, y + 0.95, z], [10.35, y + 0.95, z]]), ...posts] }
}

const column = (x: number, z: number): Part => block({ x: [x, x + COLUMNS.wide], y: [0, UPPER_FLOOR.y[0]], z: [z, z + COLUMNS.wide] }, LINE)

export const house: readonly Part[] = [
  { faces: [], strokes: hatchedShadow() },
  ...BEHIND.map(tree),
  lowerFloor(),
  ...COLUMNS.z.map((z) => column(COLUMNS.x, z)),
  terrace(),
  person(12.1, 4.4),
  upperFloor(),
  railing(),
  person(2.2, 9),
  ...IN_FRONT.map(tree),
]
