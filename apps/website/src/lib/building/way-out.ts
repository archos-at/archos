import type { Grid } from '../contours'
import type { Flat } from './drawing'
import { DEPTH, house, LENGTH } from './house'

/** The longest way to a safe place outside that OIB-Richtlinie 2 allows, in metres (Ausgabe Mai 2023, 5.1.1). */
export const LONGEST_WAY = 40
/** The two ends of the corridor. The building has the first door; the second is the one a visitor can add. */
export const EXITS: readonly Flat[] = [[0, 8.05], [LENGTH, 8.05]]
export type ExitCount = 1 | 2

const CELL = 0.15
const SHOULDER = 0.28
const BREAST = 1
const COLS = Math.round(LENGTH / CELL)
const ROWS = Math.round(DEPTH / CELL)
const STRIDE = COLS + 1

const obstaclesWith = (exits: ExitCount) => house.solids.filter(
  ({ level, material, only, x1, x0, z0, z1 }) =>
    level === 0 && only !== (exits === 1 ? 'after' : 'before') && (((material === 'wall' || material === 'glass') && z0 < BREAST && z1 > BREAST - 0.2) || (material === 'furniture' && x1 - x0 > 0.45)),
)
const OBSTACLES = { 1: obstaclesWith(1), 2: obstaclesWith(2) }
const blocked = (x: number, y: number, clearance: number, exits: ExitCount): boolean =>
  OBSTACLES[exits].some((box) => x > box.x0 - clearance && x < box.x1 + clearance && y > box.y0 - clearance && y < box.y1 + clearance)

interface Ways {
  ways: Float32Array
  open: Uint8Array
}
const known = new Map<ExitCount, Ways>()

/** The walking distance to the exit from every point of the ground floor, found by sweeping the plan until it settles. */
function ways(exits: ExitCount): Ways {
  const before = known.get(exits)
  if (before) return before
  const open = new Uint8Array(STRIDE * (ROWS + 1))
  const found = new Float32Array(open.length).fill(Infinity)
  for (let r = 0; r <= ROWS; r += 1) for (let c = 0; c <= COLS; c += 1) open[r * STRIDE + c] = blocked(c * CELL, r * CELL, SHOULDER, exits) ? 0 : 1
  for (const exit of EXITS.slice(0, exits)) {
    const [exitC, exitR] = [Math.round(exit[0] / CELL), Math.round(exit[1] / CELL)]
    for (let r = exitR - 1; r <= exitR + 1; r += 1) {
      open[r * STRIDE + exitC] = 1
      found[r * STRIDE + exitC] = Math.abs(r - exitR) * CELL
    }
  }
  const at = (c: number, r: number): number => (c < 0 || r < 0 || c > COLS || r > ROWS ? Infinity : found[r * STRIDE + c])
  for (let changed = true, round = 0; changed; round += 1) {
    changed = false
    const [right, down] = [(round & 1) === 0, (round & 2) === 0]
    for (let i = 0; i <= ROWS; i += 1) {
      const r = down ? i : ROWS - i
      for (let j = 0; j <= COLS; j += 1) {
        const c = right ? j : COLS - j
        const here = r * STRIDE + c
        if (!open[here]) continue
        const a = Math.min(at(c - 1, r), at(c + 1, r))
        const b = Math.min(at(c, r - 1), at(c, r + 1))
        const nearest = Math.min(a, b)
        if (nearest === Infinity) continue
        const way = Math.abs(a - b) >= CELL ? nearest + CELL : (a + b + Math.sqrt(2 * CELL * CELL - (a - b) ** 2)) / 2
        if (way < found[here] - 1e-4) {
          found[here] = way
          changed = true
        }
      }
    }
  }
  const all = { ways: found, open }
  known.set(exits, all)
  return all
}

/** How far the distances run on under walls and furniture, so a contour line ends below them and not in front. */
const CELLS_UNDER = 6

/** The distances as a surface whose contour lines run around the walls. Its x and y are plan metres. */
export function wayField(exits: ExitCount = 1): Grid {
  let values = Float32Array.from(ways(exits).ways)
  for (let ring = 0; ring < CELLS_UNDER; ring += 1) {
    const before = values
    values = before.map((way, i) => {
      if (way !== Infinity) return way
      const around = [i - 1, i + 1, i - STRIDE, i + STRIDE].map((k) => before[k] ?? Infinity).filter((near) => near !== Infinity)
      return around.length ? around.reduce((sum, near) => sum + near, 0) / around.length : way
    })
  }
  values = values.map((way) => (way === Infinity ? NaN : way))
  return { cols: COLS, rows: ROWS, cell: CELL, values }
}

const clearBetween = ([ax, ay]: Flat, [bx, by]: Flat, exits: ExitCount): boolean => {
  const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.05)
  for (let i = 1; i < steps; i += 1) if (blocked(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps, SHOULDER - 0.03, exits)) return false
  return true
}

const lengthOf = (points: readonly Flat[]): number =>
  points.reduce((sum, [x, y], i) => (i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1])), 0)

export interface WayOut {
  points: Flat[]
  metres: number
}

/** The shortest way out from the free place nearest to a point, pulled tight around the corners. */
export function wayOut([x, y]: Flat, exits: ExitCount = 1): WayOut {
  const { ways: field, open } = ways(exits)
  let start = -1
  let nearest = Infinity
  for (let i = 0; i < field.length; i += 1) {
    if (!open[i] || field[i] === Infinity) continue
    const away = Math.hypot((i % STRIDE) * CELL - x, Math.floor(i / STRIDE) * CELL - y)
    if (away < nearest) [nearest, start] = [away, i]
  }
  const walked: Flat[] = []
  for (let here = start; ; ) {
    walked.push([(here % STRIDE) * CELL, Math.floor(here / STRIDE) * CELL])
    if (field[here] < CELL) break
    let next = here
    let steepest = 0
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        const c = (here % STRIDE) + dc
        const r = Math.floor(here / STRIDE) + dr
        if ((!dr && !dc) || c < 0 || r < 0 || c > COLS || r > ROWS || !open[r * STRIDE + c]) continue
        const fall = (field[here] - field[r * STRIDE + c]) / Math.hypot(dc, dr)
        if (fall > steepest) [steepest, next] = [fall, r * STRIDE + c]
      }
    }
    if (next === here) break
    here = next
  }
  const [lastX] = walked[walked.length - 1]
  walked.push(EXITS[lastX < LENGTH / 2 ? 0 : 1])
  const points: Flat[] = [walked[0]]
  for (let i = 0; i < walked.length - 1; ) {
    let far = walked.length - 1
    while (far > i + 1 && !clearBetween(walked[i], walked[far], exits)) far -= 1
    points.push(walked[far])
    i = far
  }
  return { points, metres: lengthOf(points) }
}
