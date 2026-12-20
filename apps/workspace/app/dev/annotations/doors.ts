import { SHEET_HEIGHT, SHEET_WIDTH } from './fixtures'

const LEAF = 26

export interface Door {
  x: number
  wall: number
  swing: 1 | -1
}

export const DOORS: readonly Door[] = [
  ...[110, 250, 380, 500].map((x): Door => ({ x, wall: 320, swing: 1 })),
  ...[120, 260, 390].map((x): Door => ({ x, wall: 270, swing: -1 })),
]

export const UNSURE_DOOR = 6

type Line = [number, number, number, number]

export function doorLines({ x, wall, swing }: Door): Line[] {
  const arc = [0, 30, 60, 90].map((degrees): [number, number] => {
    const angle = (degrees * Math.PI) / 180
    return [x + LEAF * Math.cos(angle), wall + swing * LEAF * Math.sin(angle)]
  })
  return [[x, wall, x, wall + swing * LEAF], ...arc.slice(1).map(([x1, y1], index): Line => [arc[index][0], arc[index][1], x1, y1])]
}

export function doorBox({ x, wall, swing }: Door): [number, number, number, number] {
  const top = Math.max(wall, wall + swing * LEAF)
  return [+(x / SHEET_WIDTH).toFixed(5), +(1 - top / SHEET_HEIGHT).toFixed(5), +(LEAF / SHEET_WIDTH).toFixed(5), +(LEAF / SHEET_HEIGHT).toFixed(5)]
}
