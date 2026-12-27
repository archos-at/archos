import { COLUMNS, GLAZING, GROUND_FLOOR, SITE, TERRACE, TREES, UPPER_FLOOR, type Block } from './house'
import { turned, seenFrom, type Vec } from './space'
import { arc, edges, FINE, HEAVY, LINE, stroke, type Ink, type Stroke } from './stroke'

export interface Sheet {
  wide: number
  high: number
  strokes: Stroke[]
}

type Spot = readonly [x: number, y: number]
const flat = ([x, y]: Spot): Vec => [x, y, 0]
const line = (x0: number, y0: number, x1: number, y1: number, ink?: Ink): Stroke => stroke([[x0, y0, 0], [x1, y1, 0]], ink)
const box = (x0: number, y0: number, x1: number, y1: number, ink?: Ink): Stroke[] => edges([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], ink)
const ring = (x: number, y: number, r: number, ink?: Ink, from = 0, to = Math.PI * 2): Stroke => stroke(arc(from, to, (a) => flat([x + Math.cos(a) * r, y + Math.sin(a) * r])), ink)
const tick = (x: number, y: number, size: number, ink = HEAVY): Stroke => stroke([[x - size, y, 0], [x - size * 0.3, y - size * 0.7, 0], [x + size, y + size * 0.8, 0]], ink)
const many = (count: number, draw: (i: number) => Stroke | Stroke[]): Stroke[] => Array.from({ length: count }, (_, i) => draw(i)).flat()

const PLAN_WIDE = 3.4
export const PLAN_SCALE = PLAN_WIDE / (SITE.x[1] - SITE.x[0])
export const SITE_CENTRE = { x: (SITE.x[0] + SITE.x[1]) / 2, z: (SITE.z[0] + SITE.z[1]) / 2 }
export const onPlan = (x: number, z: number): Spot => [(x - SITE_CENTRE.x) * PLAN_SCALE, (SITE_CENTRE.z - z) * PLAN_SCALE]

const WALL = 0.35

function plan(): Sheet {
  const run = (x0: number, z0: number, x1: number, z1: number, ink = LINE): Stroke => line(...onPlan(x0, z0), ...onPlan(x1, z1), ink)
  const path = (points: readonly Spot[], ink?: Ink): Stroke => stroke(points.map(([x, z]) => flat(onPlan(x, z))), ink)
  const area = ({ x, z }: Pick<Block, 'x' | 'z'>, ink?: Ink): Stroke[] => box(...onPlan(x[0], z[1]), ...onPlan(x[1], z[0]), ink)
  const door = (x: number, z: number, wide: number): Stroke[] => [
    run(x, z, x, z - wide),
    stroke(arc(0, Math.PI / 2, (a) => flat(onPlan(x + Math.cos(a) * wide, z - Math.sin(a) * wide))), FINE),
  ]
  const dash = 0.7
  const dashed = (x0: number, z0: number, x1: number, z1: number): Stroke[] => {
    const length = Math.hypot(x1 - x0, z1 - z0)
    const at = (along: number): Spot => [x0 + ((x1 - x0) * along) / length, z0 + ((z1 - z0) * along) / length]
    return many(Math.max(1, Math.round(length / (dash * 2))), (i) => run(...at(i * dash * 2), ...at(Math.min(length, i * dash * 2 + dash)), FINE))
  }
  const { x: [west, eastSide], z: [north, southSide] } = GROUND_FLOOR
  const [innerWest, innerEast, innerNorth, innerSouth] = [west + WALL, eastSide - WALL, north + WALL, southSide - WALL]
  const upper = UPPER_FLOOR
  const { south: window, door: entrance, east: side } = GLAZING
  const southWall: Spot[] = [[west, window[0]], [window[1], entrance[0]], [entrance[1], eastSide]]
  const eastWall: Spot[] = [[north, side[0]], [side[1], southSide]]
  const table = { x: 3.6, z: 6.02 }
  return {
    wide: PLAN_WIDE,
    high: PLAN_SCALE * (SITE.z[1] - SITE.z[0]),
    strokes: [
      ...[run(west, north, eastSide, north, HEAVY), run(west, north, west, southSide, HEAVY), run(innerWest, innerNorth, innerEast, innerNorth), run(innerWest, innerNorth, innerWest, innerSouth)],
      ...southWall.flatMap(([from, to]) => [run(from, southSide, to, southSide, HEAVY), run(Math.max(from, innerWest), innerSouth, Math.min(to, innerEast), innerSouth)]),
      ...eastWall.flatMap(([from, to]) => [run(eastSide, from, eastSide, to, HEAVY), run(innerEast, Math.max(from, innerNorth), innerEast, Math.min(to, innerSouth))]),
      ...[...window, ...entrance].map((x) => run(x, innerSouth, x, southSide)),
      ...side.map((z) => run(innerEast, z, eastSide, z)),
      ...[0.12, 0.23].flatMap((depth) => [run(window[0], southSide - depth, window[1], southSide - depth, FINE), run(eastSide - depth, side[0], eastSide - depth, side[1], FINE)]),
      ...door(entrance[0], innerSouth, entrance[1] - entrance[0]),
      ...[run(6.4, innerNorth, 6.4, 4.8), run(6.6, innerNorth, 6.6, 4.6), run(3.2, innerNorth, 3.2, 4.8), run(3.4, innerNorth, 3.4, 4.8), run(3.2, 4.8, 3.4, 4.8)],
      ...[run(innerWest, 4.6, 2.2, 4.6), run(innerWest, 4.8, 2.2, 4.8), run(2.2, 4.6, 2.2, 4.8), run(6.6, 4.6, 9.1, 4.6), run(6.4, 4.8, 9.1, 4.8), run(9.1, 4.6, 9.1, 4.8)],
      ...[...door(2.2, 4.6, 1), ...door(9.1, 4.6, 1.05)],
      ...many(9, (i) => run(3.7 + i * 0.3, innerNorth, 3.7 + i * 0.3, 3.1, FINE)),
      ...[ring(...onPlan(table.x, table.z), 0.62 * PLAN_SCALE), ...many(4, (i) => ring(...onPlan(table.x + Math.cos(i * 1.57) * 0.95, table.z + Math.sin(i * 1.57) * 0.95), 0.23 * PLAN_SCALE, FINE))],
      ...area({ x: [5.3, 7.3], z: [6.2, 7] }, FINE),
      ...area(TERRACE, LINE),
      ...many(6, (i) => run(TERRACE.x[0], 7.97 + i * 0.37, TERRACE.x[1], 7.97 + i * 0.37, FINE)),
      ...dashed(upper.x[0], upper.z[0], upper.x[1], upper.z[0]),
      ...dashed(upper.x[1], upper.z[0], upper.x[1], upper.z[1]),
      ...dashed(upper.x[1], upper.z[1], eastSide, upper.z[1]),
      ...dashed(upper.x[0], upper.z[0], upper.x[0], north),
      ...COLUMNS.z.map((z) => {
        const [x1, z1] = [COLUMNS.x + COLUMNS.wide, z + COLUMNS.wide]
        return path([[COLUMNS.x, z], [x1, z], [x1, z1], [COLUMNS.x, z1], [COLUMNS.x, z]], HEAVY)
      }),
      ...[run(0, -1.4, 14, -1.4, FINE), ...[0, 3.4, 10.5, 14].map((x) => run(x - 0.25, -1.15, x + 0.25, -1.65, LINE))],
      ...TREES.map(({ x, z, reach }) => ring(...onPlan(x, z), reach * PLAN_SCALE, FINE)),
      ...area({ x: [12.2, 17.4], z: [11, 12] }, LINE),
      ...[run(12.6, 11.35, 15.2, 11.35, FINE), run(12.6, 11.7, 14.2, 11.7, FINE)],
    ],
  }
}

function minutes(): Sheet {
  const lengths = [1.35, 1.2, 0.9, 1.42, 1.3, 1.1, 0.7]
  return {
    wide: 1.9,
    high: 2.6,
    strokes: [
      line(-0.72, 1.02, 0.2, 1.02, HEAVY),
      line(-0.72, 0.87, -0.2, 0.87, FINE),
      ...many(lengths.length, (i) => line(-0.72, 0.58 - i * 0.115 - Math.floor(i / 3) * 0.1, -0.72 + lengths[i], 0.58 - i * 0.115 - Math.floor(i / 3) * 0.1, FINE)),
      ...many(3, (i) => [...box(-0.72, -0.87 + i * 0.16, -0.61, -0.76 + i * 0.16, FINE), line(-0.52, -0.81 + i * 0.16, 0.1 + i * 0.14, -0.81 + i * 0.16, FINE)]),
      ...[tick(-0.655, -0.49, 0.05, LINE), tick(-0.655, -0.65, 0.05, LINE)],
      stroke(arc(0, 9, (a) => flat([0.24 + a * 0.05, -1.02 + Math.sin(a * 2.1) * 0.07 * (1.3 - a / 9)]), 90)),
    ],
  }
}

function model(): Sheet {
  const from = seenFrom(38, 28)
  const spot = (x: number, y: number, z: number): Vec => {
    const [sx, sy] = turned(from, [x - 7, y - 2.6, z - 4])
    return [sx * 0.112, sy * 0.112 + 0.05, 0]
  }
  const solid = ({ x: [x0, x1], y: [y0, y1], z: [z0, z1] }: Block): Stroke[] => [
    ...edges([spot(x0, y1, z0), spot(x1, y1, z0), spot(x1, y1, z1), spot(x0, y1, z1)]),
    ...([[x0, z1], [x1, z1], [x1, z0]] as const).map(([x, z]) => stroke([spot(x, y0, z), spot(x, y1, z)])),
    stroke([spot(x0, y0, z1), spot(x1, y0, z1)]),
    stroke([spot(x1, y0, z1), spot(x1, y0, z0)]),
  ]
  return {
    wide: 2.7,
    high: 2.1,
    strokes: [
      ...many(6, (i) => stroke([spot(-2 + i * 3.6, 0, -3), spot(-2 + i * 3.6, 0, 11)], FINE)),
      ...many(5, (i) => stroke([spot(-2, 0, -3 + i * 3.5), spot(16, 0, -3 + i * 3.5)], FINE)),
      ...solid(GROUND_FLOOR),
      ...solid(UPPER_FLOOR),
    ],
  }
}

function mail(): Sheet {
  return {
    wide: 2.6,
    high: 1.7,
    strokes: [
      line(-1.3, 0.85, 0, -0.12),
      line(1.3, 0.85, 0, -0.12),
      line(-1.3, -0.85, -0.36, 0.15, FINE),
      line(1.3, -0.85, 0.36, 0.15, FINE),
      ...[line(-0.42, -0.42, 0.42, -0.42, FINE), line(-0.42, -0.55, 0.42, -0.55, FINE), line(-0.42, -0.68, 0.1, -0.68, FINE)],
    ],
  }
}

function detail(): Sheet {
  return {
    wide: 2.1,
    high: 2.6,
    strokes: [
      ...[line(-0.62, -1.02, -0.62, 0.9), line(-0.5, -1.02, -0.5, 0.78), line(0.02, -1.02, 0.02, 0.28, HEAVY), line(0.4, -1.02, 0.4, 0.28, HEAVY), line(0.5, -1.02, 0.5, 0.28)],
      ...[line(0.02, 0.28, 0.86, 0.28, HEAVY), line(0.02, 0.28, 0.02, 0.5, HEAVY), line(0.02, 0.5, 0.86, 0.5, HEAVY), line(-0.5, 0.78, 0.86, 0.78), line(-0.62, 0.9, 0.86, 0.9, HEAVY)],
      ...many(17, (i) => line(i % 2 ? 0.02 : -0.5, -1.02 + i * 0.09, i % 2 ? -0.5 : 0.02, -0.93 + i * 0.09, FINE)),
      ...many(8, (i) => line(0.02 + i * 0.1, i % 2 ? 0.78 : 0.5, 0.12 + i * 0.1, i % 2 ? 0.5 : 0.78, FINE)),
      ...many(9, (i) => line(0.02, -0.98 + i * 0.13, 0.4, -0.84 + i * 0.13, FINE)),
      ...many(5, (i) => line(0.08 + i * 0.15, 0.28, 0.22 + i * 0.15, 0.5, FINE)),
      ...[line(-0.7, 0.9, -0.7, 1.04), line(-0.7, 1.04, -0.42, 1.04), line(-0.42, 1.04, -0.42, 0.9)],
      ...[line(-0.25, -0.5, 0.86, -0.5, FINE), line(0.2, -0.75, 0.86, -0.75, FINE), ring(-0.25, -0.5, 0.025), ring(0.2, -0.75, 0.025)],
    ],
  }
}

function decision(): Sheet {
  const option = (x: number, wide: number, high: number): Stroke[] => [...box(x - wide / 2, 0.1, x + wide / 2, 0.1 + high), line(x - 0.36, 0.1, x + 0.36, 0.1, FINE)]
  return {
    wide: 2.7,
    high: 1.9,
    strokes: [
      line(-1.08, 0.72, -0.3, 0.72, HEAVY),
      ...option(-0.85, 0.42, 0.24),
      ...option(0, 0.3, 0.44),
      ...option(0.85, 0.5, 0.3),
      ...box(0.72, 0.4, 1.02, 0.52),
      ring(0.85, 0.27, 0.44, HEAVY, 0.4, 0.4 + Math.PI * 2.08),
      tick(0.85, -0.42, 0.14),
      ...many(3, (i) => [line(-1.15 + i * 0.85, -0.12, -0.55 + i * 0.85, -0.12, FINE), line(-1.15 + i * 0.85, -0.24, -0.75 + i * 0.85, -0.24, FINE)]),
      ...[line(-1.08, -0.62, 0.3, -0.62, FINE), line(-1.08, -0.74, -0.1, -0.74, FINE)],
    ],
  }
}

export const sheets: readonly Sheet[] = [plan(), minutes(), model(), mail(), detail(), decision()]
