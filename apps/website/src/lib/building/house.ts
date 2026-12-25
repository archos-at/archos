import type { Building, Flat, FloorLine, Person, Tree } from './drawing'
import type { Solid } from './solids'

export const LENGTH = 39
export const DEPTH = 12
export const CLEAR_HEIGHT = 2.5
export const FLOORS = [0.15, 3, 5.85, 8.7] as const
export const STOREYS = 3
/** The storey the plan states differ on, and whose clear height the section measures. */
export const UPPER = 1
/** The height a floor plan is cut at, above its floor. */
export const PLAN_CUT = 1.25

const SLAB = 0.35
const OUTER = 0.4
const INNER = 0.15
const UPPER_END = 24.4
const CORRIDOR = { from: 7.15, to: 8.95 }

interface Opening {
  at: number
  width: number
  sill?: number
  head?: number
  glass?: boolean
}

type Only = Solid['only']
interface Named { only?: Only; id?: string }

/** The two walls whose fire rating the model check misses. */
const UNRATED: Named = { id: 'unrated' }

const solids: Solid[] = []
const lines: FloorLine[] = []

/** A wall along x or y with its openings cut out: piers, sills, lintels and panes. */
function wall(level: number, axis: 'x' | 'y', from: number, to: number, across: number, thickness: number, openings: readonly Opening[] = [], named: Named = {}): void {
  const floor = FLOORS[level]
  const add = (material: Solid['material'], a0: number, a1: number, z0: number, z1: number, inset = 0, low = false): void => {
    if (a1 - a0 < 0.01 || z1 - z0 < 0.01) return
    const [b0, b1] = [across + inset, across + thickness - inset]
    solids.push({ material, level, ...named, ...(low && { low }), z0: floor + z0, z1: floor + z1, ...(axis === 'x' ? { x0: a0, x1: a1, y0: b0, y1: b1 } : { x0: b0, x1: b1, y0: a0, y1: a1 }) })
  }
  let reached = from
  for (const { at, width, sill = 0, head = 2.2, glass = false } of openings) {
    add('wall', reached, at, 0, CLEAR_HEIGHT)
    add('wall', at, at + width, 0, sill, 0, true)
    if (glass) add('glass', at, at + width, sill, head, thickness / 2 - 0.03)
    add('wall', at, at + width, head, CLEAR_HEIGHT)
    reached = at + width
  }
  add('wall', reached, to, 0, CLEAR_HEIGHT)
}

function furniture(level: number, x: number, y: number, wide: number, deep: number, high: number, named: Named = {}): void {
  const z0 = FLOORS[level]
  solids.push({ material: 'furniture', level, x0: x, y0: y, z0, x1: x + wide, y1: y + deep, z1: z0 + high, ...named })
}

const CHAIR = 0.42
function table(level: number, x: number, y: number, wide: number, deep: number, seats: number, named: Named = {}): void {
  furniture(level, x, y, wide, deep, 0.74, named)
  const gap = wide / seats
  for (let i = 0; i < seats; i += 1) {
    const left = x + gap * (i + 0.5) - CHAIR / 2
    furniture(level, left, y - CHAIR - 0.1, CHAIR, CHAIR, 0.45, named)
    furniture(level, left, y + deep + 0.1, CHAIR, CHAIR, 0.45, named)
  }
}

function desk(level: number, x: number, y: number, named: Named = {}): void {
  furniture(level, x, y, 1.6, 0.8, 0.74, named)
  furniture(level, x, y + 0.85, 1.6, 0.8, 0.74, named)
  furniture(level, x + 0.55, y - CHAIR - 0.12, CHAIR, CHAIR, 0.45, named)
  furniture(level, x + 0.55, y + 1.77, CHAIR, CHAIR, 0.45, named)
}

function singleDesk(level: number, x: number, y: number): void {
  furniture(level, x, y, 1.6, 0.8, 0.74)
  furniture(level, x + 0.55, y - CHAIR - 0.12, CHAIR, CHAIR, 0.45)
}

function doorSwing(level: number, hingeX: number, hingeY: number, width: number, towardsX: 1 | -1, towardsY: 1 | -1, drawn: Partial<FloorLine> = {}): void {
  const arc = Array.from({ length: 11 }, (_, i): Flat => {
    const turn = (i / 10) * (Math.PI / 2)
    return [hingeX + Math.cos(turn) * width * towardsX, hingeY + Math.sin(turn) * width * towardsY]
  })
  lines.push({ level, points: [[hingeX, hingeY], ...arc.slice().reverse()], colour: 'soft', width: 0.75, ...drawn })
}

function stair(level: number, x: number, y: number): void {
  const floor = FLOORS[level]
  const [treads, going, wide, rise] = [8, 0.3, 1.15, 0.165]
  for (let i = 0; i < treads; i += 1) {
    solids.push({ material: 'furniture', level, x0: x + 1.2 + i * going, x1: x + 1.2 + (i + 1) * going, y0: y, y1: y + wide, z0: floor, z1: floor + rise * (i + 1) })
    solids.push({ material: 'furniture', level, x0: x + 1.2 + i * going, x1: x + 1.2 + (i + 1) * going, y0: y + wide + 0.1, y1: y + 2 * wide + 0.1, z0: floor, z1: Math.min(CLEAR_HEIGHT - 0.05, rise * (2 * treads - i)) + floor })
  }
  furniture(level, x + 1.2 + treads * going, y, 1.2, 2 * wide + 0.1, rise * treads)
}

const every = (from: number, to: number, bay: number, opening: Omit<Opening, 'at'>): Opening[] => {
  const found: Opening[] = []
  for (let at = from; at + opening.width <= to; at += bay) found.push({ at, ...opening })
  return found
}

/** The rooms behind the corridor on every storey: a stair, washrooms, stores. */
function core(level: number, end: number, partitions: readonly number[]): void {
  wall(level, 'x', OUTER, end, CORRIDOR.to, INNER, [
    { at: 3.1, width: 1 },
    { at: 9.4, width: 0.9 },
    ...partitions.map((x) => ({ at: x + 0.5, width: 0.9 })).filter(({ at }) => at + 1 < end),
  ])
  wall(level, 'y', CORRIDOR.to + INNER, DEPTH - OUTER, 8.8, INNER)
  for (const x of partitions) wall(level, 'y', CORRIDOR.to + INNER, DEPTH - OUTER, x, INNER)
  stair(level, 3.2, 9.15)
  for (let i = 0; i < 3; i += 1) furniture(level, 9.1 + i * 1.25, 10.9, 0.42, 0.6, 0.42)
  for (const x of partitions) doorSwing(level, x + 0.5, CORRIDOR.to + INNER, 0.9, 1, 1)
  doorSwing(level, 3.1, CORRIDOR.to + INNER, 1, 1, 1)
  doorSwing(level, 9.4, CORRIDOR.to + INNER, 0.9, 1, 1)
}

/** Ground floor: cafeteria, kitchen, workshop and a seminar room on one corridor with one way out, in the west. A second one, in the east, belongs to the later state. */
function groundFloor(): void {
  const level = 0
  solids.push({ material: 'slab', level, id: 'floor-0', x0: 0, x1: LENGTH, y0: 0, y1: DEPTH, z0: -0.2, z1: FLOORS[0] })
  wall(level, 'x', 0, LENGTH, 0, OUTER, every(0.8, 38.8, 3, { width: 2.4, head: 2.3, glass: true }))
  wall(level, 'x', 0, LENGTH, DEPTH - OUTER, OUTER, every(1.3, 38.8, 3, { width: 1.2, sill: 1, glass: true }))
  wall(level, 'y', OUTER, DEPTH - OUTER, 0, OUTER, [{ at: 2.4, width: 2.4, head: 2.3, glass: true }, { at: 7.35, width: 1.4 }])
  wall(level, 'y', OUTER, 7.1, LENGTH - OUTER, OUTER, [{ at: 2.4, width: 2.4, sill: 0.8, glass: true }])
  wall(level, 'y', 9, DEPTH - OUTER, LENGTH - OUTER, OUTER)
  wall(level, 'y', 7.1, 9, LENGTH - OUTER, OUTER, [], { only: 'before' })
  wall(level, 'y', 7.1, 9, LENGTH - OUTER, OUTER, [{ at: 7.35, width: 1.4 }], { only: 'after' })
  core(level, LENGTH - OUTER, [13, 20, 27])
  wall(level, 'x', OUTER, LENGTH - OUTER, CORRIDOR.from - INNER, INNER, [
    { at: 2, width: 2.4 }, { at: 8, width: 2.4 }, { at: 13, width: 1 }, { at: 19, width: 1.4 }, { at: 30.8, width: 1 },
  ])
  for (const x of [12, 17, 30]) wall(level, 'y', OUTER, CORRIDOR.from - INNER, x, INNER, x === 12 ? [{ at: 3, width: 1.2 }] : [])
  doorSwing(level, 13, CORRIDOR.from - INNER, 1, 1, -1)
  doorSwing(level, 31.8, CORRIDOR.from - INNER, 1, -1, -1)
  for (const x of [1.4, 4.9, 8.4]) for (const y of [1.5, 4.4]) table(level, x, y, 2.4, 0.8, 3)
  furniture(level, 12.15, 0.6, 0.65, 2.2, 0.9)
  furniture(level, 13.1, 0.5, 3.8, 0.65, 0.9)
  furniture(level, 13.7, 2.8, 2.2, 1.1, 0.9)
  for (const x of [18.6, 22.4, 26.2]) for (const y of [1.3, 4.1]) furniture(level, x, y, 2.4, 1.2, 0.9)
  furniture(level, 21.6, 6.35, 7.6, 0.6, 2)
  for (const x of [32, 34.4]) for (const y of [1, 3.2]) table(level, x, y, 1.6, 0.8, 2)
  furniture(level, 14, 10.9, 5, 0.6, 2)
  furniture(level, 21.4, 10.2, 1.4, 1, 1.6)
  furniture(level, 24, 10.2, 1.4, 1, 1.6)
  for (const x of [28.6, 31.6, 34.6]) singleDesk(level, x, 10.7)
}

/** Upper floor: offices. The later plan state adds a meeting room, a run of cupboards and a second door. */
function upperFloor(): void {
  const level = UPPER
  solids.push({ material: 'slab', level, id: 'floor-1', x0: 0, x1: LENGTH, y0: 0, y1: DEPTH, z0: FLOORS[1] - SLAB, z1: FLOORS[1] })
  wall(level, 'x', 0, LENGTH, 0, OUTER, every(0.9, 38.8, 3, { width: 2.2, sill: 0.8, glass: true }))
  wall(level, 'x', 0, LENGTH, DEPTH - OUTER, OUTER, every(1.3, 38.8, 3, { width: 1.2, sill: 1, glass: true }))
  wall(level, 'y', OUTER, DEPTH - OUTER, 0, OUTER, [{ at: 2.4, width: 2.4, sill: 0.8, glass: true }, { at: 7.35, width: 1.4, sill: 0.8, glass: true }])
  wall(level, 'y', OUTER, DEPTH - OUTER, LENGTH - OUTER, OUTER, [{ at: 2.4, width: 2.4, sill: 0.8, glass: true }])
  core(level, LENGTH - OUTER, [13, 20, 27])
  wall(level, 'x', OUTER, 34.5, CORRIDOR.from - INNER, INNER, [{ at: 9.2, width: 1.6 }, { at: 21, width: 1 }, { at: 30.8, width: 1 }])
  for (const x of [20, 30]) wall(level, 'y', OUTER, CORRIDOR.from - INNER, x, INNER, [], UNRATED)
  doorSwing(level, 22, CORRIDOR.from - INNER, 1, -1, -1)
  doorSwing(level, 31.8, CORRIDOR.from - INNER, 1, -1, -1)

  const meeting: Named = { only: 'after', id: 'change-1' }
  wall(level, 'y', OUTER, 4.7, 12, INNER, [], meeting)
  wall(level, 'y', OUTER, 4.7, 17.3, INNER, [], meeting)
  wall(level, 'x', 12, 17.45, 4.7, INNER, [{ at: 12.4, width: 1 }, { at: 13.8, width: 3.2, head: 2.3, glass: true }], meeting)
  table(level, 13.4, 2, 2.8, 1.1, 3, meeting)
  desk(level, 12.6, 1.5, { only: 'before' })
  desk(level, 15.6, 1.5, { only: 'before' })

  for (let i = 0; i < 8; i += 1) furniture(level, 2 + i * 0.8, 6.35, 0.8, 0.65, 2.1, { only: 'after', id: 'change-2' })

  wall(level, 'x', 34.5, LENGTH - OUTER, CORRIDOR.from - INNER, INNER, [], { only: 'before' })
  wall(level, 'x', 34.5, LENGTH - OUTER, CORRIDOR.from - INNER, INNER, [{ at: 36.4, width: 1 }], { only: 'after' })
  solids.push({ material: 'furniture', level, only: 'after', id: 'change-3', x0: 36.4, x1: 36.46, y0: 6, y1: 7, z0: FLOORS[1], z1: FLOORS[1] + 2.1 })
  doorSwing(level, 36.4, CORRIDOR.from - INNER, 1, 1, -1, { colour: 'mark', width: 1.25, only: 'after' })

  for (const x of [1.6, 5, 8.4]) desk(level, x, 1.5)
  for (const x of [21.4, 24.4, 27.4]) desk(level, x, 1.5)
  furniture(level, 22.6, 6.35, 6.8, 0.6, 1.2)
  for (const x of [32, 35]) for (const y of [1.2, 3.6]) table(level, x, y, 1.8, 0.8, 2)
  furniture(level, 14, 10.9, 5, 0.6, 2)
  for (const x of [21.6, 24.4, 28.6, 31.6, 34.6]) singleDesk(level, x, 10.7)
}

/** Top floor: shorter than the others, with a terrace on the roof beside it. */
function topFloor(): void {
  const level = 2
  solids.push({ material: 'slab', level, id: 'floor-2', x0: 0, x1: LENGTH, y0: 0, y1: DEPTH, z0: FLOORS[2] - SLAB, z1: FLOORS[2] })
  wall(level, 'x', 0, UPPER_END, 0, OUTER, every(0.9, 24.2, 3, { width: 2.2, sill: 0.8, glass: true }))
  wall(level, 'x', 0, UPPER_END, DEPTH - OUTER, OUTER, every(1.3, 24.2, 3, { width: 1.2, sill: 1, glass: true }))
  wall(level, 'y', OUTER, DEPTH - OUTER, 0, OUTER, [{ at: 2.4, width: 2.4, sill: 0.8, glass: true }])
  wall(level, 'y', OUTER, DEPTH - OUTER, UPPER_END - OUTER, OUTER, [{ at: 1.2, width: 4.6, head: 2.3, glass: true }, { at: 7.35, width: 1.4 }])
  core(level, UPPER_END - OUTER, [13])
  wall(level, 'x', OUTER, UPPER_END - OUTER, CORRIDOR.from - INNER, INNER, [{ at: 4, width: 1 }, { at: 12, width: 1 }, { at: 19, width: 1.6 }])
  for (const x of [8, 16]) wall(level, 'y', OUTER, CORRIDOR.from - INNER, x, INNER)
  for (const x of [1.6, 5]) desk(level, x, 1.5)
  table(level, 10, 2.4, 3.6, 1.2, 4)
  for (const x of [17.6, 21]) desk(level, x, 1.5)
  const floor = FLOORS[2]
  const rail = (x0: number, x1: number, y0: number, y1: number): void =>
    void solids.push({ material: 'glass', level, x0, x1, y0, y1, z0: floor, z1: floor + 1 })
  rail(UPPER_END, LENGTH - 0.1, 0.1, 0.15)
  rail(UPPER_END, LENGTH - 0.1, DEPTH - 0.15, DEPTH - 0.1)
  rail(LENGTH - 0.15, LENGTH - 0.1, 0.15, DEPTH - 0.15)
  for (const y of [1.4, 8.6]) table(level, 30, y, 2.4, 0.9, 3)
  for (const y of [1, 5, 9]) furniture(level, 36.4, y, 1.2, 2, 0.6)
}

function roof(): void {
  const z0 = FLOORS[3] - SLAB
  solids.push({ material: 'slab', level: 3, id: 'floor-3', x0: 0, x1: UPPER_END, y0: 0, y1: DEPTH, z0, z1: FLOORS[3] })
  for (const x of [5, 11, 17]) solids.push({ material: 'furniture', level: 3, x0: x, x1: x + 2.4, y0: 4.6, y1: 7, z0: FLOORS[3], z1: FLOORS[3] + 0.4 })
}

groundFloor()
upperFloor()
topFloor()
roof()

const GROUND = -0.2
const trees: Tree[] = [
  { at: [-5, 14.5, GROUND], radius: 2 },
  { at: [5.5, 17, GROUND], radius: 2.3 },
  { at: [17, 15.6, GROUND], radius: 1.8 },
  { at: [30, 16.6, GROUND], radius: 2.4 },
  { at: [43.5, 13, GROUND], radius: 2 },
  { at: [44, 2, GROUND], radius: 1.7 },
  { at: [25.5, -5.4, GROUND], radius: 1.9 },
  { at: [6, -5.8, GROUND], radius: 1.6 },
]

const people: Person[] = [
  { at: [4.4, 3.2, FLOORS[1]], level: 1, tall: 1.74 },
  { at: [8, 3.2, FLOORS[1]], level: 1, tall: 1.66 },
  { at: [12.7, 3.2, FLOORS[2]], level: 2, tall: 1.8 },
  { at: [7.6, 3.2, FLOORS[0]], level: 0, tall: 1.7 },
]

export const house: Building = { solids, floors: FLOORS, tallLevel: UPPER, trees, people, lines }

export const UNRATED_WALL = { at: [30.07, 4, FLOORS[UPPER] + CLEAR_HEIGHT] as const, level: UPPER }

export interface Change {
  id: string
  at: readonly [x: number, y: number, z: number]
}

export const CHANGES: readonly Change[] = [
  { id: 'change-1', at: [14.8, 2.55, FLOORS[UPPER] + 0.8] },
  { id: 'change-2', at: [5.2, 6.65, FLOORS[UPPER] + 1.2] },
  { id: 'change-3', at: [36.9, 6.55, FLOORS[UPPER]] },
]
