import { sample, smooth, trace, type Grid } from './contours'

export const WIDTH = 1600
export const HEIGHT = 512
export const STREAMS = 4

const CELL = 8
const GAP = 20
const OUTERMOST = 150
const ISLAND = { x: 800, y: 256, reach: 150, stretch: 1.75 }
const HILLS = [[676, 276, 92], [812, 222, 88], [908, 290, 76]] as const

const around = (x: number, y: number): number => Math.hypot((x - ISLAND.x) / ISLAND.stretch, y - ISLAND.y)
const grid = (height: (x: number, y: number) => number): Grid => sample(WIDTH / CELL, HEIGHT / CELL, CELL, height)

export function passing(): string[] {
  const field = grid((x, y) => {
    const distance = around(x, y)
    return distance < ISLAND.reach ? 0 : (y - ISLAND.y) * (1 - (ISLAND.reach / distance) ** 2)
  })
  const levels = Array.from({ length: (2 * OUTERMOST) / GAP + 1 }, (_, i) => i * GAP - OUTERMOST)
  return Array.from({ length: STREAMS }, (_, stream) =>
    levels.filter((_, i) => i % STREAMS === stream).flatMap((level) => trace(field, level).map((line) => smooth(line, 2))).join(''),
  )
}

export function kept(): string {
  const land = grid((x, y) => {
    const shore = Math.max(0, 1 - (around(x, y) / (ISLAND.reach - 26)) ** 4)
    return shore * (0.35 + HILLS.reduce((sum, [cx, cy, reach]) => sum + Math.exp(-(((x - cx) / reach) ** 2) - ((y - cy) / (reach * 0.72)) ** 2), 0))
  })
  return Array.from({ length: 11 }, (_, i) => trace(land, 0.08 + i * 0.118).map((line) => smooth(line, 2)).join('')).join('')
}
