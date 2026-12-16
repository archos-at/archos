import type { Vec3 } from './viewpoint'

export interface AxisLine {
  tag: string
  start: Vec3
  end: Vec3
}

interface ScreenPoint {
  x: number
  y: number
}

const MARKER = Array.from('IFCGRID(', (char) => char.charCodeAt(0))

/** Whether a STEP file holds an IfcGrid, found by bytes so a file without one is never decoded for it. */
export function hasGrid(bytes: Uint8Array): boolean {
  for (let at = bytes.indexOf(MARKER[0]!); at !== -1; at = bytes.indexOf(MARKER[0]!, at + 1)) {
    if (MARKER.every((code, offset) => bytes[at + offset] === code)) return true
  }
  return false
}

export function axesInRenderFrame(
  axes: readonly { tag: string; start: readonly number[]; end: readonly number[] }[],
  offset: Vec3
): AxisLine[] {
  const shift = ([x = 0, y = 0, z = 0]: readonly number[]): Vec3 => ({ x: x - offset.x, y: y - offset.y, z: z - offset.z })
  return axes.map((axis) => ({ tag: axis.tag, start: shift(axis.start), end: shift(axis.end) }))
}

export interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** The part of a screen segment inside a rectangle, or null when none of it is (Liang–Barsky). */
export function visibleSegment(a: ScreenPoint, b: ScreenPoint, rect: ScreenRect): [ScreenPoint, ScreenPoint] | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let from = 0
  let to = 1
  const edges: [number, number][] = [
    [-dx, a.x - rect.left],
    [dx, rect.right - a.x],
    [-dy, a.y - rect.top],
    [dy, rect.bottom - a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from > to) return null
  }
  return [
    { x: a.x + dx * from, y: a.y + dy * from },
    { x: a.x + dx * to, y: a.y + dy * to },
  ]
}
