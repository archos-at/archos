import type { CameraPose } from './camera-frame'
import type { AxisLine } from './plan-axes'
import type { WorldBox } from '@/lib/annotations/view-frame'
import type { Vec3 } from './viewpoint'

type Project = (point: Vec3) => { x: number; y: number } | null

export interface StoreyLevel {
  name: string
  elevation: number | null
}

export interface ScreenLevel {
  name: string
  height: string
  y: number
  left: number
  right: number
}

export interface ScreenAxis {
  tag: string
  x: number
  top: number
  bottom: number
}

/** Whether the camera looks level, as an elevation does. */
export function looksLevel({ position, target }: CameraPose): boolean {
  const dx = target.x - position.x
  const dy = target.y - position.y
  const dz = target.z - position.z
  const length = Math.hypot(dx, dy, dz)
  return length > 0 && Math.abs(dy) / length < 0.02
}

export function heightLabel(metres: number, locale: string): string {
  const rounded = Math.round(metres * 100) / 100
  const digits = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(rounded))
  if (rounded === 0) return `±${digits}`
  return `${rounded > 0 ? '+' : '−'}${digits}`
}

function present<T>(value: T | null): value is T {
  return value !== null
}

export function levelsOnScreen(
  levels: readonly StoreyLevel[],
  storeyBase: number,
  box: WorldBox,
  project: Project,
  locale: string
): ScreenLevel[] {
  return levels.flatMap((level) => {
    if (level.elevation === null) return []
    const y = storeyBase + level.elevation
    const corners = [box.min.x, box.max.x]
      .flatMap((x) => [box.min.z, box.max.z].map((z) => project({ x, y, z })))
      .filter(present)
    if (corners.length === 0) return []
    const xs = corners.map((corner) => corner.x)
    return [
      {
        name: level.name,
        height: heightLabel(level.elevation, locale),
        y: corners.reduce((sum, corner) => sum + corner.y, 0) / corners.length,
        left: Math.min(...xs),
        right: Math.max(...xs),
      },
    ]
  })
}

/** The axes an elevation looks along: each stands as one vertical line through the model's height. */
export function axesOnScreen(axes: readonly AxisLine[], box: WorldBox, project: Project, tolerance = 2): ScreenAxis[] {
  return axes.flatMap((axis) => {
    const a = project(axis.start)
    const b = project(axis.end)
    if (!a || !b || Math.abs(a.x - b.x) > tolerance) return []
    const x = (axis.start.x + axis.end.x) / 2
    const z = (axis.start.z + axis.end.z) / 2
    const top = project({ x, y: box.max.y, z })
    const bottom = project({ x, y: box.min.y, z })
    if (!top || !bottom) return []
    return [{ tag: axis.tag, x: (a.x + b.x) / 2, top: Math.min(top.y, bottom.y), bottom: Math.max(top.y, bottom.y) }]
  })
}
