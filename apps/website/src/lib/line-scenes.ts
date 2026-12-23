export const WIDTH = 1000
export const HEIGHT = 860
export const LINES = 48
export const POINTS = 96

export interface Scene {
  xy: Float32Array
  marked: Float32Array
  weight: Float32Array
  cover: number
}

interface Place {
  x: number
  y: number
  marked?: number
}

const THIN = 1.2
const HEAVY = 3

function scene(place: (line: number, along: number) => Place, { weight = () => THIN, cover = 0 }: { weight?: (line: number) => number; cover?: number } = {}): Scene {
  const xy = new Float32Array(LINES * POINTS * 2)
  const marked = new Float32Array(LINES * POINTS)
  for (let line = 0; line < LINES; line += 1) {
    for (let point = 0; point < POINTS; point += 1) {
      const at = line * POINTS + point
      const spot = place(line, point / (POINTS - 1))
      xy[at * 2] = spot.x
      xy[at * 2 + 1] = spot.y
      marked[at] = spot.marked ?? 0
    }
  }
  return { xy, marked, weight: Float32Array.from({ length: LINES }, (_, line) => weight(line)), cover }
}

const bell = (distance: number): number => Math.exp(-distance * distance)
const clamp = (value: number): number => Math.min(1, Math.max(0, value))

const sheet = (u: number, v: number, lift: number): Place => ({ x: 500 + u * 330 + v * 120, y: 560 + v * 132 - u * 46 - lift })

const PER_SHEET = LINES / 2
export const revisions = scene((line, along) => {
  const upper = line >= PER_SHEET
  const [u, v] = [along * 2 - 1, ((line % PER_SHEET) / (PER_SHEET - 1)) * 2 - 1]
  const relief = 16 * Math.sin(u * 2.6 + v * 1.4) + 8 * Math.sin(u * 5 - v * 2)
  const change = upper ? bell(Math.hypot(u - 0.24, (v - 0.05) * 1.15) / 0.36) : 0
  return { ...sheet(u, v, relief + (upper ? 285 : 0) + change * 118), marked: clamp((change - 0.07) * 9) }
})

export const SOURCE = { line: 37, x: 590, y: 640 }
export const source = scene((line, along) => {
  const x = 40 + along * 920
  const rest = 96 + line * 14.6 + 7 * Math.sin(along * 7 + line * 0.16)
  if (line > SOURCE.line) return { x, y: rest + 26 * bell((x - SOURCE.x) / 120) * bell((line - SOURCE.line) / 5) }
  const depth = line / SOURCE.line
  const reach = 16 + 150 * (1 - depth) ** 1.5
  const pull = 1 / (1 + ((x - SOURCE.x) / reach) ** 2) ** 1.25
  return { x, y: rest + (SOURCE.y - (SOURCE.line - line) * 1.4 - rest) * pull }
}, { weight: (line) => (line === SOURCE.line ? HEAVY : THIN) })

const FOUND = 27
const SHEET = { wide: 420, high: 300, corner: 16 }
function sheetEdge(along: number): readonly [x: number, y: number] {
  const { wide, high, corner } = SHEET
  const arc = (corner * Math.PI) / 2
  const sides = [wide - 2 * corner, high - 2 * corner, wide - 2 * corner, high - 2 * corner]
  const turns = [[wide - corner, corner], [wide - corner, high - corner], [corner, high - corner], [corner, corner]]
  let left = along * (sides.reduce((sum, side) => sum + side, 0) + 4 * arc)
  for (let side = 0; side < 4; side += 1) {
    const heading = (side * Math.PI) / 2
    const [cx, cy] = turns[side]
    const start = [cx + corner * Math.sin(heading) - sides[side] * Math.cos(heading), cy - corner * Math.cos(heading) - sides[side] * Math.sin(heading)]
    if (left <= sides[side]) return [start[0] + left * Math.cos(heading), start[1] + left * Math.sin(heading)]
    left -= sides[side]
    if (left <= arc) return [cx + corner * Math.sin(heading + left / corner), cy - corner * Math.cos(heading + left / corner)]
    left -= arc
  }
  return [corner, 0]
}
export const archive = scene((line, along) => {
  const [a, b] = sheetEdge(along)
  const behind = LINES - 1 - line
  const gap = line === FOUND ? 0 : 40 * Math.sign(FOUND - line) * bell((line - FOUND) / 9)
  const x = 66 + behind * 9.6 + gap * 0.9 + 5 * Math.sin(line * 0.5)
  const y = 452 - behind * 4.8 - gap * 0.5
  return { x: x + a, y: y + b + a * 0.16 - (line === FOUND ? 218 : 0) }
}, { weight: (line) => (line === FOUND ? HEAVY : THIN), cover: 1 })

const MISFIT = { x: 610, y: 420 }
const RING = LINES - 1
export const marked = scene((line, along) => {
  if (line === RING) {
    const turn = -2.3 + along * Math.PI * 2.12
    const reach = 1 + 0.07 * Math.sin(turn * 2 + 1) - along * 0.06
    return { x: MISFIT.x + Math.cos(turn) * 150 * reach, y: MISFIT.y + Math.sin(turn) * 118 * reach, marked: 1 }
  }
  const x = 40 + along * 920
  const rest = 70 + line * 15.4 + 26 * Math.sin(along * 3.4 + line * 0.035) - 40 * along
  const [dx, dy] = [(x - MISFIT.x) / 62, (rest - MISFIT.y) / 44]
  const twist = bell(Math.hypot(dx, dy))
  return { x: x - dy * 34 * twist, y: rest + dx * 62 * twist }
}, { weight: (line) => (line === RING ? HEAVY : THIN) })

export const rest = scene((line, along) => ({ x: 40 + along * 920, y: 78 + line * 15 + (4 + line * 0.32) * Math.sin(along * 5.2 + line * 0.045) }))

export const scenes = [revisions, source, archive, marked, rest] as const
