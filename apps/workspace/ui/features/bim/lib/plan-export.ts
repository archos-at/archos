import type { RenderFrameInfo } from '@ifc-lite/geometry/world-frame'
import { worldPoint } from './viewpoint'

export type PlanFormat = 'dxf' | 'pdf'

export interface PlanExport {
  nonce: number
  format: PlanFormat
  title: string
  onPlan: (file: Blob | null) => void
}

/** A plan drawn in the render frame, written back in the model's own metres, so the DXF lies on the project's coordinates. */
export function planToWorld(frame: RenderFrameInfo | null, cutMetres: number): (point: { x: number; y: number }) => { x: number; y: number } {
  return (point) => {
    const world = worldPoint({ x: point.x, y: cutMetres, z: -point.y }, frame)
    return { x: world.x, y: world.y }
  }
}

export function planFilename(filename: string | null, format: PlanFormat): string {
  return `${(filename ?? 'modell').replace(/\.(ifc|ifczip)$/i, '')}-grundriss.${format}`
}
