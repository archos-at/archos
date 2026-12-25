export const WIDTH = 1216
export const HEIGHT = 540
export const ASKED = { x: 308, y: 330 }
export const FOUND = { x: 808, y: 150, size: 20 }

const STEP = 20
const WAVE = 21
const FADE = 420
const BAND = 40

export interface Dots {
  band: number
  size: number
  marks: string
}

function size(x: number, y: number): number {
  const away = Math.hypot(x - ASKED.x, y - ASKED.y)
  const wave = Math.exp(-away / FADE) * (0.5 + 0.5 * Math.cos(away / WAVE))
  const room = Math.min(1, Math.hypot(x - FOUND.x, y - FOUND.y) / 90)
  return Math.round(2 * (1.3 + 7.6 * wave * room))
}

export const bandOf = ({ x, y }: { x: number; y: number }): number => Math.floor(Math.hypot(x - ASKED.x, y - ASKED.y) / BAND)

export function dots(): Dots[] {
  const groups = new Map<string, Dots>()
  for (let x = 8; x < WIDTH; x += STEP) {
    for (let y = 10; y < HEIGHT; y += STEP) {
      if (x === FOUND.x && y === FOUND.y) continue
      const dot = { band: bandOf({ x, y }), size: size(x, y) }
      const key = `${dot.band} ${dot.size}`
      const group = groups.get(key) ?? { ...dot, marks: '' }
      group.marks += `M${x} ${y}h.01`
      groups.set(key, group)
    }
  }
  return [...groups.values()].sort((a, b) => a.band - b.band)
}
