export const WIDTH = 1000
export const HEIGHT = 400

export const GATES = [260, 400, 540, 680, 820] as const

const STRANDS = 52
const HINT_GATE = 3
const STOPPED_AT: ReadonlyMap<number, number> = new Map([
  [3, 0], [7, 1], [11, 0], [15, 2], [19, 0], [24, 1], [28, 0], [31, 4], [35, 1], [39, 0], [43, 2], [48, 0],
])
const WITH_HINT: ReadonlySet<number> = new Set([9, 26, 41])

const BUNDLE = 132
const MARGIN = 6
const MOST_SWING = 42
const STEP = 20

export interface Strand {
  points: readonly (readonly [x: number, y: number])[]
  stoppedAt: number | null
  hintAt: readonly [x: number, y: number] | null
}

function seeded(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

const inside = (y: number): number => Math.min(HEIGHT - MARGIN, Math.max(MARGIN, y))

const settle = (x: number): number => {
  const t = Math.min(1, x / GATES[GATES.length - 1])
  return t * t * (3 - 2 * t)
}

export function strands(): Strand[] {
  const random = seeded(11)
  const arriving = STRANDS - STOPPED_AT.size
  let arrived = 0
  return Array.from({ length: STRANDS }, (_, i) => {
    const gate = STOPPED_AT.get(i) ?? null
    const slot = arrived
    if (gate === null) arrived += 1
    const start = inside(HEIGHT * (i / (STRANDS - 1)) + (random() - 0.5) * 60)
    const end = HEIGHT / 2 + (slot / (arriving - 1) - 0.5) * BUNDLE
    const swing = (random() - 0.5) * 2 * Math.min(MOST_SWING, start - MARGIN, HEIGHT - MARGIN - start)
    const [phase, pace] = [random() * 6, 60 + random() * 50]
    const at = (x: number): number => {
      const settled = settle(x)
      return Math.round(((start + Math.sin(x / pace + phase) * swing) * (1 - settled) + end * settled) * 10) / 10
    }
    const last = gate === null ? WIDTH : GATES[gate]
    const points = Array.from({ length: last / STEP + 1 }, (_, n) => [n * STEP, at(n * STEP)] as const)
    return { points, stoppedAt: gate, hintAt: WITH_HINT.has(i) ? [GATES[HINT_GATE], at(GATES[HINT_GATE])] : null }
  })
}

const between = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): string => `${(ax + bx) / 2} ${Math.round((ay + by) * 5) / 10}`

export function curve(points: Strand['points']): string {
  const [first, ...rest] = points
  const bends = rest.slice(0, -1).map((point, i) => `Q${point.join(' ')} ${between(point, rest[i + 1])}`)
  return `M${first.join(' ')}${bends.join('')}L${rest[rest.length - 1].join(' ')}`
}
