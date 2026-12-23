export const WIDTH = 1000
export const HEIGHT = 600

export const FUNCTIONS_PER_TOOL = [
  12, 3, 1, 12, 7, 10, 4, 3, 13, 3, 1, 4, 1, 8, 7, 8, 7, 1, 8, 2, 5, 2, 3, 2, 5, 4, 2, 6,
  5, 7, 8, 7, 7, 6, 7, 8, 3, 4, 1, 9, 8, 6, 6, 4, 2, 7, 7, 5, 5, 6, 3, 4, 7, 12, 7, 3,
  2, 2, 1, 3, 3, 3, 2, 6, 5, 12, 6, 5, 2, 2, 4, 1, 7, 6, 1, 1, 1, 1, 1, 1, 1, 1,
] as const

const NAMES = 12
const GAP = 3.6
const MARGIN = 14
const start = { x: 0, y: HEIGHT / 2 }
const tenth = (value: number): number => Math.round(value * 10) / 10

const total = FUNCTIONS_PER_TOOL.reduce((sum, count) => sum + count, 0)
const step = (HEIGHT - 2 * MARGIN - GAP * (FUNCTIONS_PER_TOOL.length - 1)) / total

const middles = FUNCTIONS_PER_TOOL.map((count, bundle) => {
  const before = FUNCTIONS_PER_TOOL.slice(0, bundle).reduce((sum, lines) => sum + lines, 0)
  return MARGIN + (before + count / 2) * step + bundle * GAP
})

const nearest = (y: number): number => middles.reduce((best, at, bundle) => (Math.abs(at - y) < Math.abs(middles[best] - y) ? bundle : best), 0)

export const NAMED: readonly { bundle: number; y: number }[] = Array.from({ length: NAMES }, (_, n) => {
  const bundle = nearest(MARGIN + 8 + (n * (HEIGHT - 2 * MARGIN - 16)) / (NAMES - 1))
  return { bundle, y: tenth(middles[bundle]) }
})

const reach = (bundle: number): number =>
  NAMED.some((named) => named.bundle === bundle) ? WIDTH : 700 + 220 * (0.5 + 0.5 * Math.sin(bundle * 1.7) * Math.cos(bundle * 0.61 + 1))

export function bundles(): string[][] {
  return FUNCTIONS_PER_TOOL.map((count, bundle) =>
    Array.from({ length: count }, (_, line) => {
      const y = tenth(middles[bundle] + (line - (count - 1) / 2) * step)
      return `M${start.x} ${start.y}C250 ${start.y} 230 ${y} 540 ${y}H${tenth(reach(bundle))}`
    }),
  )
}
