import type { Line2D, Point2D } from '@ifc-lite/drawing-2d'

export interface LabelSize {
  width: number
  height: number
}

interface Span {
  min: Point2D
  max: Point2D
}

const STEPS = [
  [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -2], [0, 2], [-2, 0], [2, 0],
] as const

function crosses({ start, end }: Line2D, left: number, top: number, right: number, bottom: number): boolean {
  let from = 0
  let to = 1
  const dx = end.x - start.x
  const dy = end.y - start.y
  for (const [p, q] of [[-dx, start.x - left], [dx, right - start.x], [-dy, start.y - top], [dy, bottom - start.y]] as const) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from > to) return false
  }
  return true
}

/** The spot nearest the middle of a room where its label covers no line of the plan, staying inside the room; the middle when none is clear. */
export function clearSpot(at: Point2D, span: Span, size: LabelSize, lines: readonly Line2D[]): Point2D {
  const halfWidth = size.width / 2
  const halfHeight = size.height / 2
  for (const [sx, sy] of STEPS) {
    const x = at.x + sx * size.height
    const y = at.y + sy * size.height
    const left = x - halfWidth
    const right = x + halfWidth
    const top = y - halfHeight
    const bottom = y + halfHeight
    if (left < span.min.x || right > span.max.x || top < span.min.y || bottom > span.max.y) continue
    if (!lines.some((line) => crosses(line, left, top, right, bottom))) return { x, y }
  }
  return at
}

/** The lines a label must keep clear of: what the cut draws and the door and window symbols. */
export function labelObstacles(drawing: { lines: readonly { line: Line2D; category: string }[]; planSymbols?: readonly { lines: readonly Line2D[] }[] }): Line2D[] {
  return [...drawing.lines.filter((line) => line.category === 'cut').map((line) => line.line), ...(drawing.planSymbols ?? []).flatMap((symbol) => symbol.lines)]
}
