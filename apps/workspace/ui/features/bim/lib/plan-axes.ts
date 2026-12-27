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

export function axisSegments(axes: readonly AxisLine[]): Float32Array {
  return Float32Array.from(axes.flatMap(({ start, end }) => [start.x, start.y, start.z, end.x, end.y, end.z]))
}

/** Whether the model stands between the eye and an axis end: the ray through the end hits something nearer. */
export function hiddenBehind(eye: Vec3, end: Vec3, hit: Vec3 | null, slack = 0.3): boolean {
  if (!hit) return false
  const reach = (point: Vec3) => Math.hypot(point.x - eye.x, point.y - eye.y, point.z - eye.z)
  return reach(hit) < reach(end) - slack
}

export interface AxisSpacing {
  metres: number
  at: Vec3
  inward: Vec3
}

const PARALLEL = Math.sin((1 * Math.PI) / 180)

export function axisSpacings(axes: readonly AxisLine[]): AxisSpacing[] {
  const families: { d: { x: number; z: number }; members: { offset: number; foot: Vec3 }[] }[] = []
  for (const { start, end } of axes) {
    const length = Math.hypot(end.x - start.x, end.z - start.z)
    if (length < 1e-6) continue
    let d = { x: (end.x - start.x) / length, z: (end.z - start.z) / length }
    if (d.x < 0 || (d.x === 0 && d.z < 0)) d = { x: -d.x, z: -d.z }
    let family = families.find((f) => Math.abs(f.d.x * d.z - f.d.z * d.x) < PARALLEL)
    if (!family) families.push((family = { d, members: [] }))
    const along = (p: Vec3) => p.x * family!.d.x + p.z * family!.d.z
    const foot = along(start) <= along(end) ? start : end
    family.members.push({ offset: foot.x * family.d.z - foot.z * family.d.x, foot })
  }
  return families.flatMap(({ d, members }) => {
    const sorted = [...members].sort((p, q) => p.offset - q.offset)
    return sorted.slice(1).flatMap((next, index) => {
      const prev = sorted[index]!
      const metres = next.offset - prev.offset
      if (metres < 0.01) return []
      const at = { x: (prev.foot.x + next.foot.x) / 2, y: (prev.foot.y + next.foot.y) / 2, z: (prev.foot.z + next.foot.z) / 2 }
      return [{ metres, at, inward: { x: at.x + d.x, y: at.y, z: at.z + d.z } }]
    })
  })
}
