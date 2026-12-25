import type { Line2D, Point2D } from '@ifc-lite/drawing-2d'
import { visibleSegment } from './plan-axes'

export interface LabelSize {
  width: number
  height: number
}

interface Span {
  min: Point2D
  max: Point2D
}

const REACH = 6
const STEPS_PER_HEIGHT = 3
const STEPS = Array.from({ length: (2 * REACH + 1) ** 2 }, (_, i) => [(i % (2 * REACH + 1)) - REACH, Math.floor(i / (2 * REACH + 1)) - REACH] as const).sort(
  ([ax, ay], [bx, by]) => Math.abs(ay) + 1.5 * Math.abs(ax) - (Math.abs(by) + 1.5 * Math.abs(bx)) || ay - by
)

function crosses({ start, end }: Line2D, left: number, top: number, right: number, bottom: number): boolean {
  return visibleSegment(start, end, { left, top, right, bottom }) !== null
}

/** The spot nearest the middle of a room where its label covers no line of the plan, staying inside the room; the middle when none is clear. */
export function clearSpot(at: Point2D, span: Span, size: LabelSize, lines: readonly Line2D[]): Point2D {
  const halfWidth = size.width / 2
  const halfHeight = size.height / 2
  const step = size.height / STEPS_PER_HEIGHT
  const near = lines.filter((line) => crosses(line, span.min.x, span.min.y, span.max.x, span.max.y))
  for (const [sx, sy] of STEPS) {
    const x = at.x + sx * step
    const y = at.y + sy * step
    const left = x - halfWidth
    const right = x + halfWidth
    const top = y - halfHeight
    const bottom = y + halfHeight
    if (left < span.min.x || right > span.max.x || top < span.min.y || bottom > span.max.y) continue
    if (!near.some((line) => crosses(line, left, top, right, bottom))) return { x, y }
  }
  return at
}

/** The lines a label must keep clear of: what the cut draws and the door and window symbols. */
export function labelObstacles(drawing: { lines: readonly { line: Line2D; category: string }[]; planSymbols?: readonly { lines: readonly Line2D[] }[] }): Line2D[] {
  return [...drawing.lines.filter((line) => line.category === 'cut').map((line) => line.line), ...(drawing.planSymbols ?? []).flatMap((symbol) => symbol.lines)]
}
