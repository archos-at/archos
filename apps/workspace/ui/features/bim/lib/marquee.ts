import type { WorldBox } from '@/lib/annotations/view-frame'
import type { Vec3 } from './viewpoint'

export interface ScreenPoint {
  x: number
  y: number
}

export interface ScreenRect {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function marqueeRect(a: ScreenPoint, b: ScreenPoint): ScreenRect {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }
}

function corners({ min, max }: WorldBox): Vec3[] {
  const out: Vec3[] = []
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) out.push({ x, y, z })
  return out
}

/** The touched components that lie wholly inside the rectangle, as a window selection in CAD keeps them. */
export function enclosedPicks(
  touched: Iterable<number>,
  rect: ScreenRect,
  boxOf: (id: number) => WorldBox | null,
  project: (point: Vec3) => ScreenPoint | null
): number[] {
  const inside = (point: ScreenPoint | null) =>
    point !== null && point.x >= rect.x0 && point.x <= rect.x1 && point.y >= rect.y0 && point.y <= rect.y1
  return [...touched].filter((id) => {
    const box = boxOf(id)
    return box !== null && corners(box).every((corner) => inside(project(corner)))
  })
}
