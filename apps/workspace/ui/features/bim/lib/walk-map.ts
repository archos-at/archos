import type { Drawing2D, Point2D } from '@ifc-lite/drawing-2d'

export const WALK_MAP_MAX = { width: 200, height: 150, padding: 10 }

/** A storey drawn small, north up: the plan's 2D y is the render frame's z, so a world point (x, z) lands at (x, z) scaled. */
export interface WalkMap {
  width: number
  height: number
  scale: number
  originX: number
  originY: number
  /** Cut walls and columns, filled. */
  fill: string
  /** Cut outlines, door swings and window frames. */
  ink: string
}

function ringPath(ring: readonly Point2D[], at: (point: Point2D) => string): string {
  return ring.map((point, i) => `${i ? 'L' : 'M'}${at(point)}`).join('') + 'Z'
}

export function walkMapOf(drawing: Drawing2D, max = WALK_MAP_MAX): WalkMap | null {
  const { min, max: top } = drawing.bounds
  const spanX = top.x - min.x
  const spanY = top.y - min.y
  if (!(spanX > 0 && spanY > 0)) return null
  const scale = Math.min((max.width - 2 * max.padding) / spanX, (max.height - 2 * max.padding) / spanY)
  const width = Math.ceil(spanX * scale + 2 * max.padding)
  const height = Math.ceil(spanY * scale + 2 * max.padding)
  const originX = (width - spanX * scale) / 2 - min.x * scale
  const originY = (height - spanY * scale) / 2 - min.y * scale
  const at = (point: Point2D) => `${(originX + point.x * scale).toFixed(1)} ${(originY + point.y * scale).toFixed(1)}`
  const fill = drawing.cutPolygons
    .flatMap(({ polygon }) => [polygon.outer, ...polygon.holes])
    .filter((ring) => ring.length >= 3)
    .map((ring) => ringPath(ring, at))
    .join('')
  const segments = [
    ...drawing.lines.filter((line) => line.category === 'cut' && line.visibility !== 'hidden').map((line) => line.line),
    ...(drawing.planSymbols ?? []).flatMap((symbol) => symbol.lines),
  ]
  const ink = segments.map(({ start, end }) => `M${at(start)}L${at(end)}`).join('')
  return { width, height, scale, originX, originY, fill, ink }
}

export function onMap(map: WalkMap, x: number, z: number): { x: number; y: number } {
  return { x: map.originX + x * map.scale, y: map.originY + z * map.scale }
}

export function offMap(map: WalkMap, px: number, py: number): { x: number; z: number } {
  return { x: (px - map.originX) / map.scale, z: (py - map.originY) / map.scale }
}
