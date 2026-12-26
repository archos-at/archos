import { distance, type Vec } from './space'

export const POINTS = 33

export interface Stroke {
  points: Vec[]
  straight: boolean
  weight: number
  tone: number
}

export interface Ink {
  weight: number
  tone: number
}

export const HEAVY: Ink = { weight: 1.7, tone: 1 }
export const LINE: Ink = { weight: 1.1, tone: 1 }
export const FINE: Ink = { weight: 0.8, tone: 0.55 }

export function stroke(path: readonly Vec[], { weight, tone }: Ink = LINE): Stroke {
  const lengths = path.slice(1).map((to, i) => distance(path[i], to))
  const whole = lengths.reduce((sum, length) => sum + length, 0)
  const points = Array.from({ length: POINTS }, (_, i): Vec => {
    let left = (whole * i) / (POINTS - 1)
    let leg = 0
    while (leg < lengths.length - 1 && left > lengths[leg]) left -= lengths[leg++]
    const t = lengths[leg] ? Math.min(1, left / lengths[leg]) : 0
    const [a, b] = [path[leg], path[leg + 1]]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  })
  return { points, straight: path.length === 2, weight, tone }
}

export const edges = (corners: readonly Vec[], ink?: Ink): Stroke[] => corners.map((corner, i) => stroke([corner, corners[(i + 1) % corners.length]], ink))

export const arc = (from: number, to: number, place: (angle: number) => Vec, steps = 48): Vec[] =>
  Array.from({ length: steps + 1 }, (_, i) => place(from + ((to - from) * i) / steps))
