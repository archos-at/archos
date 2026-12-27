import { sample, smooth, trace } from './contours'

export const WIDTH = 280
export const HEIGHT = 190

const ROWS = 11
const row = (i: number): number => 15 + i * 16

function seeded(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

function files(): string {
  const random = seeded(7)
  return Array.from({ length: ROWS }, (_, i) => {
    const pieces: string[] = []
    for (let x = 2 + (i % 4) * 9; x < WIDTH - 12;) {
      const long = 12 + random() * 34
      pieces.push(`M${Math.round(x)} ${row(i)}H${Math.round(Math.min(WIDTH - 2, x + long))}`)
      x += long + 11 + random() * 9
    }
    return pieces.join('')
  }).join('')
}

function fading(): string {
  const random = seeded(17)
  return Array.from({ length: ROWS }, (_, i) => {
    const kept = 96 + random() * 60
    let drawn = `M2 ${row(i)}H${Math.round(kept)}`
    let [x, gap, dash] = [kept, 4, 20]
    while (x + gap < WIDTH - 2) {
      x += gap
      drawn += `M${Math.round(x)} ${row(i)}h${Math.max(0.5, Math.round(dash))}`
      x += dash
      gap *= 1.32
      dash *= 0.56
    }
    return drawn
  }).join('')
}

function conversation(): string {
  const [left, right, middle] = [62, WIDTH - 62, HEIGHT / 2]
  return [-62, -34, -12, 12, 34, 62].map((bow) => `M${left} ${middle}C${left + 40} ${middle + bow} ${right - 40} ${middle + bow} ${right} ${middle}`).join('')
}

function memory(): string {
  const hills = [[92, 104, 58], [176, 74, 50], [204, 128, 44]] as const
  const ground = sample(WIDTH / 5, HEIGHT / 5, 5, (x, y) => {
    const edge = Math.min(1, Math.min(x, WIDTH - x, y, HEIGHT - y) / 16)
    return edge * hills.reduce((sum, [cx, cy, reach]) => sum + Math.exp(-(((x - cx) / reach) ** 2) - ((y - cy) / (reach * 0.78)) ** 2), 0)
  })
  return Array.from({ length: 11 }, (_, i) => trace(ground, 0.09 + i * 0.108).map((line) => smooth(line, 2)).join('')).join('')
}

export const KINDS: readonly { lines: string; dots?: string }[] = [
  { lines: files() },
  { lines: fading() },
  { lines: conversation(), dots: `M62 ${HEIGHT / 2}h0M${WIDTH - 62} ${HEIGHT / 2}h0` },
  { lines: memory() },
]
