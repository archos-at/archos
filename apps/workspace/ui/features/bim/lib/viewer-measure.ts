import { formatMetresIn } from './format-value'
import type { SnapOptions } from '@ifc-lite/renderer'

export interface MeasurePoint {
  x: number
  y: number
  z: number
}

export type MeasureSnapKind = 'vertex' | 'edge' | 'face' | 'face_center' | 'point_cloud' | 'none'

export interface MeasureAnchor {
  point: MeasurePoint
  snap: MeasureSnapKind
}

export interface Measurement {
  id: string
  from: MeasureAnchor
  to: MeasureAnchor
}

export const MEASURE_SNAP_OPTIONS: Partial<SnapOptions> = {
  snapToVertices: true,
  snapToEdges: true,
  snapToFaces: true,
  screenSnapRadius: 20,
  snapRadius: 0.1,
}

export function distanceMetres(from: MeasurePoint, to: MeasurePoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
}

export function horizontalMetres(from: MeasurePoint, to: MeasurePoint): number {
  return Math.hypot(to.x - from.x, to.z - from.z)
}

export function verticalMetres(from: MeasurePoint, to: MeasurePoint): number {
  return to.y - from.y
}

export function midpoint(from: MeasurePoint, to: MeasurePoint): MeasurePoint {
  return {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    z: (from.z + to.z) / 2,
  }
}

export function isSkew(from: MeasurePoint, to: MeasurePoint): boolean {
  const horizontal = horizontalMetres(from, to)
  const vertical = Math.abs(verticalMetres(from, to))
  return horizontal >= 0.005 && vertical >= 0.005
}

export function formatMetres(metres: number, locale: string): string {
  if (!Number.isFinite(metres)) return '—'
  const magnitude = Math.abs(metres)
  if (magnitude < 0.01) return `${Math.round(metres * 1000).toLocaleString(locale)} mm`
  return `${formatMetresIn(metres, locale)} m`
}

const pointKey = (point: MeasurePoint) => `${point.x.toFixed(3)},${point.y.toFixed(3)},${point.z.toFixed(3)}`

export function measurementId(from: MeasurePoint, to: MeasurePoint): string {
  return `${pointKey(from)}|${pointKey(to)}`
}

export function completeMeasurement(
  from: MeasureAnchor,
  to: MeasureAnchor
): Measurement | null {
  if (distanceMetres(from.point, to.point) < 0.001) return null
  return { id: measurementId(from.point, to.point), from, to }
}

export function addMeasurement(
  existing: readonly Measured[],
  next: Measured
): Measured[] {
  return [...existing.filter((candidate) => candidate.id !== next.id), next]
}

/** Without the one named, or without the last one taken; an area goes with its sides. */
export function takeBackMeasurement(measurements: readonly Measured[], id: string | null): readonly Measured[] {
  const last = id === null ? measurements.at(-1) : measurements.find((measured) => measured.id === id)
  if (!last) return measurements
  const sides = isArea(last) ? sidesOf(last) : new Set<string>()
  return measurements.filter((measured) => measured !== last && (isArea(measured) || !sides.has(sideKey(measured.from, measured.to))))
}

export interface AreaMeasurement {
  id: string
  corners: readonly MeasureAnchor[]
  squareMetres: number
}

export type Measured = Measurement | AreaMeasurement

export const isArea = (measured: Measured): measured is AreaMeasurement => 'corners' in measured

/** Newell's method: the plane's area for a polygon on a wall or a roof, its footprint when the Grundriss asks for floor area. */
export function enclosedSquareMetres(points: readonly MeasurePoint[], footprint: boolean): number {
  const normal = { x: 0, y: 0, z: 0 }
  points.forEach((p, index) => {
    const q = points[(index + 1) % points.length]!
    normal.x += (p.y - q.y) * (p.z + q.z)
    normal.y += (p.z - q.z) * (p.x + q.x)
    normal.z += (p.x - q.x) * (p.y + q.y)
  })
  return (footprint ? Math.abs(normal.y) : Math.hypot(normal.x, normal.y, normal.z)) / 2
}

export function formatSquareMetres(squareMetres: number, locale: string): string {
  return `${formatMetresIn(squareMetres, locale)} m²`
}

export function centreOf(points: readonly MeasurePoint[]): MeasurePoint {
  const sum = points.reduce((total, p) => ({ x: total.x + p.x, y: total.y + p.y, z: total.z + p.z }), { x: 0, y: 0, z: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length, z: sum.z / points.length }
}

export function completeArea(corners: readonly MeasureAnchor[], footprint: boolean): AreaMeasurement | null {
  if (corners.length < 3) return null
  const squareMetres = enclosedSquareMetres(corners.map((corner) => corner.point), footprint)
  if (squareMetres < 0.0001) return null
  return { id: `area|${corners.map((corner) => pointKey(corner.point)).join('|')}`, corners, squareMetres }
}

export interface ChainStep {
  chain: readonly MeasureAnchor[] | null
  done: Measured[]
}

export function stepChain(
  chain: readonly MeasureAnchor[] | null,
  anchor: MeasureAnchor,
  closes: (first: MeasureAnchor) => boolean,
  footprint: boolean
): ChainStep {
  const last = chain?.at(-1)
  if (!chain || !last) return { chain: [anchor], done: [] }
  if (distanceMetres(last.point, anchor.point) < 0.001) return { chain: null, done: [] }
  const first = chain[0]!
  if (chain.length >= 3 && closes(first)) {
    const area = completeArea(chain, footprint)
    const edge = completeMeasurement(last, first)
    return { chain: null, done: [edge, area].filter((measured): measured is Measured => measured !== null) }
  }
  const edge = completeMeasurement(last, anchor)
  return { chain: [...chain, anchor], done: edge ? [edge] : [] }
}

/** What the strip adds up, each once there are two: areas, and lengths that are not the sides of one. */
export function measuredTotals(measurements: readonly Measured[], locale: string): string[] {
  const areas = measurements.filter(isArea)
  const sides = new Set(areas.flatMap((area) => [...sidesOf(area)]))
  const lengths = measurements.filter((measured): measured is Measurement => !isArea(measured) && !sides.has(sideKey(measured.from, measured.to)))
  const totals: string[] = []
  if (lengths.length > 1) totals.push(formatMetres(lengths.reduce((sum, { from, to }) => sum + distanceMetres(from.point, to.point), 0), locale))
  if (areas.length > 1) totals.push(formatSquareMetres(areas.reduce((sum, area) => sum + area.squareMetres, 0), locale))
  return totals
}

const sidesOf = ({ corners }: AreaMeasurement): Set<string> =>
  new Set(corners.map((corner, index) => sideKey(corner, corners[(index + 1) % corners.length]!)))

function sideKey(a: MeasureAnchor, b: MeasureAnchor): string {
  return [pointKey(a.point), pointKey(b.point)].sort().join('>')
}
