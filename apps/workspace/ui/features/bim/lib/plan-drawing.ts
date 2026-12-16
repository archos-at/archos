import type { Drawing2D } from '@ifc-lite/drawing-2d'
import type { MeshData } from '@ifc-lite/geometry'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { isVolume } from './plan-cut'
import type { PlanOpenings } from './plan-openings'

/** The plan at a cut height of what the viewer shows: cut, projection, door swings, window frames and stair arrows. */
export async function drawPlan(
  renderer: RendererLike,
  cutMetres: number,
  hidden: ReadonlySet<number> | null | undefined,
  openings: PlanOpenings | null
): Promise<Drawing2D> {
  const meshes: MeshData[] = []
  renderer.getScene().forEachMeshData((mesh) => {
    if (!hidden?.has(mesh.expressId) && !isVolume(mesh.ifcType)) meshes.push(mesh)
  })
  const { generateFloorPlan } = await import('@ifc-lite/drawing-2d')
  return generateFloorPlan(meshes, cutMetres, { useGPU: false, includeHiddenLines: false, openingSymbols: true, stairArrows: true, openings: openings ?? undefined })
}
