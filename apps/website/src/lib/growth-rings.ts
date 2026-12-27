export const RINGS = 34
const FIRST_AT = 0.16
const LAST_AT = 0.49
const CORNERS = 72
const SQUARENESS = 2.5
const INNER = { across: 296, down: 214 }
const OUTER = { across: 640, down: 486 }

function seeded(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

export function rings(): string[] {
  const random = seeded(29)
  const waves = [2, 3, 5, 7].map((folds) => ({ folds, turn: random() * 6, drift: (random() - 0.5) * 0.05, size: 0.05 / folds }))
  const widths = Array.from({ length: RINGS }, (_, ring) => (ring === 0 ? 0 : 0.45 + random() * 1.1))
  const total = widths.reduce((sum, width) => sum + width, 0)
  let grown = 0
  return widths.map((width, ring) => {
    grown += width / total
    const across = INNER.across + (OUTER.across - INNER.across) * grown
    const down = INNER.down + (OUTER.down - INNER.down) * grown
    const points = Array.from({ length: CORNERS }, (_, corner) => {
      const angle = (corner / CORNERS) * Math.PI * 2
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      const round = 1 / (Math.abs(cos) ** SQUARENESS + Math.abs(sin) ** SQUARENESS) ** (1 / SQUARENESS)
      const wobble = waves.reduce((sum, { folds, turn, drift, size }) => sum + size * (0.35 + grown) * Math.sin(folds * angle + turn + drift * ring * folds), 1) - 0.035 * grown
      return [500 + across * round * wobble * cos, 500 + down * round * wobble * sin] as const
    })
    const near = (value: number): number => Math.round(value * 10) / 10
    const middle = (i: number): string => {
      const [a, b] = [points[i % CORNERS], points[(i + 1) % CORNERS]]
      return `${near((a[0] + b[0]) / 2)} ${near((a[1] + b[1]) / 2)}`
    }
    return `M${middle(CORNERS - 1)}${points.map(([x, y], i) => `Q${near(x)} ${near(y)} ${middle(i)}`).join('')}Z`
  })
}

export function grownRings(crossed: number): number {
  const share = (crossed - FIRST_AT) / (LAST_AT - FIRST_AT)
  return share < 0 ? 0 : Math.min(RINGS, 1 + Math.floor(share * (RINGS - 1)))
}
