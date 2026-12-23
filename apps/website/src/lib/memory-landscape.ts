import { sample, trace, type Grid, type Point } from './contours'

export const WIDTH = 1600
export const HEIGHT = 620
const CELL = 10

export interface Hill {
  x: number
  y: number
  rise: number
  reach: number
}

export const HILLS: readonly Hill[] = [
  { x: 250, y: 330, rise: 0.72, reach: 150 },
  { x: 560, y: 215, rise: 0.8, reach: 140 },
  { x: 800, y: 400, rise: 0.86, reach: 150 },
  { x: 1070, y: 225, rise: 0.78, reach: 150 },
  { x: 1370, y: 365, rise: 0.74, reach: 155 },
]

const LOWEST = 0.103
const STEP = 0.062
const COUNT = 25
export const LEVELS: readonly number[] = Array.from({ length: COUNT }, (_, i) => LOWEST + i * STEP)

function speck(x: number, y: number): number {
  let bits = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  bits = Math.imul(bits ^ (bits >>> 13), 1274126177)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967295
}

const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)
const mix = (a: number, b: number, t: number): number => a + (b - a) * t

function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [ease(x - i), ease(y - j)]
  return mix(mix(speck(i, j), speck(i + 1, j), u), mix(speck(i, j + 1), speck(i + 1, j + 1), u), v) - 0.5
}

const rise = (hill: Hill, x: number, y: number): number => hill.rise * Math.exp(-(((x - hill.x) / hill.reach) ** 2 + ((y - hill.y) / (hill.reach * 0.8)) ** 2))

function land(x: number, y: number): number {
  const [wx, wy] = [x + 70 * noise(x / 230 + 8, y / 230), y + 70 * noise(x / 230, y / 230 + 17)]
  const slope = 0.62 * Math.sin((Math.PI * y) / HEIGHT) ** 1.5
  const calm = Math.sin((Math.PI * y) / HEIGHT)
  return slope + HILLS.reduce((sum, hill) => sum + rise(hill, wx, wy), 0) + calm * (0.42 * noise(wx / 150 + 24, wy / 150) + 0.1 * noise(wx / 70, wy / 70 + 8))
}

export const landscape = (): Grid => sample(WIDTH / CELL, HEIGHT / CELL, CELL, land)

export function raise(ground: Grid, hill: Hill, into: Float32Array): Grid {
  const { cols, rows, cell, values } = ground
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      const at = r * (cols + 1) + c
      into[at] = values[at] + rise(hill, c * cell, r * cell)
    }
  }
  return { ...ground, values: into }
}

export function summit(ground: Grid, hill: Hill): Point {
  const peak = highest(ground, hill)
  for (const level of LEVELS.toReversed()) {
    for (const line of trace(ground, level)) {
      const [across, down] = [line.map(([x]) => x), line.map(([, y]) => y)]
      const [left, right, top, bottom] = [Math.min(...across), Math.max(...across), Math.min(...down), Math.max(...down)]
      if (peak[0] > left && peak[0] < right && peak[1] > top && peak[1] < bottom) return [(left + right) / 2, (top + bottom) / 2]
    }
  }
  return peak
}

function highest({ cols, rows, cell, values }: Grid, near: Hill): Point {
  let best = { height: -Infinity, x: near.x, y: near.y }
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      const height = values[r * (cols + 1) + c]
      if (height > best.height && Math.hypot(c * cell - near.x, r * cell - near.y) < near.reach * 0.7) best = { height, x: c * cell, y: r * cell }
    }
  }
  return [best.x, best.y]
}
