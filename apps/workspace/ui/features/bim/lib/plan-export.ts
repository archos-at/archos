import type { RenderFrameInfo } from '@ifc-lite/geometry/world-frame'
import { worldPoint } from './viewpoint'

export interface PlanExport {
  nonce: number
  onPlan: (dxf: string | null) => void
}

/** A plan drawn in the render frame, written back in the model's own metres, so the DXF lies on the project's coordinates. */
export function planToWorld(frame: RenderFrameInfo | null, cutMetres: number): (point: { x: number; y: number }) => { x: number; y: number } {
  return (point) => {
    const world = worldPoint({ x: point.x, y: cutMetres, z: -point.y }, frame)
    return { x: world.x, y: world.y }
  }
}

export function planFilename(filename: string | null): string {
  return `${(filename ?? 'modell').replace(/\.(ifc|ifczip)$/i, '')}-grundriss.dxf`
}
