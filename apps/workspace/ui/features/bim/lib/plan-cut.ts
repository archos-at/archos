import type { MeshData } from '@ifc-lite/geometry'
import type { CutPolygon2D, SectionCapStyleOptions } from '@ifc-lite/renderer'
import type { ViewerTheme } from './viewer-scene'
import type { CutAxis } from './section-axis'

type Rgba = [number, number, number, number]

export const CUT_FILL: Record<ViewerTheme, Rgba> = {
  light: [0.11, 0.106, 0.102, 1],
  dark: [0.86, 0.85, 0.83, 1],
}

export const OPENING_FILL: Record<ViewerTheme, Rgba> = {
  light: [1, 1, 1, 1],
  dark: [0.16, 0.16, 0.165, 1],
}

/** The picked element's cut face: the selected grey, at least 3:1 against paper and against the ink fill. */
export const SELECTED_CUT_FILL: Record<ViewerTheme, Rgba> = {
  light: [0.541, 0.529, 0.518, 1],
  dark: [0.47, 0.46, 0.45, 1],
}

const RECEDE_TOWARD: Record<ViewerTheme, readonly [number, number, number]> = {
  light: [0.98, 0.98, 0.976],
  dark: [0.086, 0.086, 0.09],
}
const DESATURATE = 0.6
const RECEDE = 0.4

const VOLUME_TYPES = new Set(['IFCSPACE', 'IFCOPENINGELEMENT', 'IFCOPENINGSTANDARDCASE', 'IFCVOIDINGELEMENT', 'IFCZONE'])

const upper = (ifcType: string | undefined): string => (ifcType ?? '').toUpperCase()

/** A room or an opening is a volume, not a solid: cut, it would fill the plan black. */
export function isVolume(ifcType: string | undefined): boolean {
  return VOLUME_TYPES.has(upper(ifcType))
}

const SEE_THROUGH_ALPHA = 0.5

export function isSeeThroughMassing({ ifcType, color }: Pick<MeshData, 'ifcType' | 'color'>): boolean {
  return upper(ifcType) === 'IFCBUILDINGELEMENTPROXY' && color[3] < SEE_THROUGH_ALPHA
}

export function isDoorOrWindow(ifcType: string | undefined): boolean {
  const type = upper(ifcType)
  return type.includes('DOOR') || type.includes('WINDOW')
}

export function capStyle(theme: ViewerTheme): SectionCapStyleOptions {
  return { fillColor: CUT_FILL[theme], strokeColor: CUT_FILL[theme], pattern: 'solid' }
}

const rendererCapKeyInAnyModel = (expressId: number): string => `*:${expressId}`

export function selectedCapHighlight(
  selectedId: number | null,
  theme: ViewerTheme
): ReadonlyMap<string, readonly [number, number, number, number]> | null {
  return selectedId === null ? null : new Map([[rendererCapKeyInAnyModel(selectedId), SELECTED_CUT_FILL[theme]]])
}

const AREA_SHARE = 0.38

export interface CutVisibility {
  hidden: ReadonlySet<number> | null
  isolated: ReadonlySet<number> | null
  areas?: ReadonlyMap<number, Rgba>
}

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const
type Span = readonly [number, number]
const spans = { x: new WeakMap<MeshData, Span>(), y: new WeakMap<MeshData, Span>(), z: new WeakMap<MeshData, Span>() }

function spanAlong(mesh: MeshData, axis: CutAxis): readonly [number, number] {
  const known = spans[axis].get(mesh)
  if (known) return known
  const positions = mesh.positions
  const index = AXIS_INDEX[axis]
  const lift = mesh.origin?.[index] ?? 0
  let min = Infinity
  let max = -Infinity
  for (let i = index; i < positions.length; i += 3) {
    const at = positions[i]
    if (at < min) min = at
    if (at > max) max = at
  }
  const span = [min + lift, max + lift] as const
  spans[axis].set(mesh, span)
  return span
}

export function meshesAcross(
  meshes: Iterable<MeshData>,
  axis: CutAxis,
  atMetres: number,
  visibility: CutVisibility
): MeshData[] {
  const across: MeshData[] = []
  for (const mesh of meshes) {
    if ((isVolume(mesh.ifcType) && !visibility.areas?.has(mesh.expressId)) || isSeeThroughMassing(mesh)) continue
    if (visibility.hidden?.has(mesh.expressId)) continue
    if (visibility.isolated && !visibility.isolated.has(mesh.expressId)) continue
    const [min, max] = spanAlong(mesh, axis)
    if (min <= atMetres && atMetres <= max) across.push(mesh)
  }
  return across
}

interface CutPolygon {
  polygon: CutPolygon2D['polygon']
  entityId: number
  ifcType: string
  modelIndex: number
}

export function capPolygons(polygons: readonly CutPolygon[], theme: ViewerTheme, areas?: CutVisibility['areas']): CutPolygon2D[] {
  const areaOf = (entityId: number): Rgba | null => {
    const colour = areas?.get(entityId)
    return colour ? [colour[0], colour[1], colour[2], AREA_SHARE] : null
  }
  return polygons
    .filter((polygon) => !isVolume(polygon.ifcType) || areaOf(polygon.entityId))
    .map((polygon) => ({
      polygon: polygon.polygon,
      ifcType: polygon.ifcType,
      expressId: polygon.entityId,
      ...(isDoorOrWindow(polygon.ifcType) ? { color: OPENING_FILL[theme] } : isVolume(polygon.ifcType) ? { color: areaOf(polygon.entityId)! } : {}),
    }))
}

function recede(color: readonly number[], theme: ViewerTheme): Rgba {
  const [r, g, b] = color
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const toward = RECEDE_TOWARD[theme]
  const channel = (c: number, i: number) => {
    const muted = c + (grey - c) * DESATURATE
    return muted + (toward[i] - muted) * RECEDE
  }
  return [channel(r, 0), channel(g, 1), channel(b, 2), 1]
}

function surfaceArea({ positions: p, indices }: Pick<MeshData, 'positions' | 'indices'>): number {
  let area = 0
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [i, j, k] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    const [ux, uy, uz] = [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]]
    const [vx, vy, vz] = [p[k] - p[i], p[k + 1] - p[i + 1], p[k + 2] - p[i + 2]]
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return area
}

/** Each element recedes from the colour covering most of its surface, so a blue couch with a white frame stays blue; one with glass keeps its colours, which an override would draw opaque. */
export function recededColours(meshes: Iterable<MeshData>, theme: ViewerTheme): Map<number, Rgba> {
  const areas = new Map<number, Map<string, { color: readonly number[]; area: number }>>()
  const seeThrough = new Set<number>()
  for (const mesh of meshes) {
    const id = mesh.expressId
    if (seeThrough.has(id)) continue
    if (mesh.color[3] < 1 || isVolume(mesh.ifcType)) {
      seeThrough.add(id)
      areas.delete(id)
      continue
    }
    const byColour = areas.get(id) ?? new Map<string, { color: readonly number[]; area: number }>()
    areas.set(id, byColour)
    const key = mesh.color.join()
    const entry = byColour.get(key) ?? { color: mesh.color, area: 0 }
    entry.area += surfaceArea(mesh)
    byColour.set(key, entry)
  }
  const colours = new Map<number, Rgba>()
  for (const [id, byColour] of areas) {
    const [first, ...rest] = byColour.values()
    const most = rest.reduce((best, entry) => (entry.area > best.area ? entry : best), first)
    colours.set(id, recede(most.color, theme))
  }
  return colours
}

export function withReceded(
  own: ReadonlyMap<number, Rgba> | null | undefined,
  receded: ReadonlyMap<number, Rgba> | null
): Map<number, Rgba> | null {
  if (!receded || receded.size === 0) return own && own.size > 0 ? new Map(own) : null
  const merged = new Map(receded)
  if (own) for (const [id, colour] of own) merged.set(id, colour)
  return merged
}
