import type { Drawing2D, Line2D } from '@ifc-lite/drawing-2d'
import type { MeshData } from '@ifc-lite/geometry'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { isVolume } from './plan-cut'
import { extentOf } from './section-axis'
import type { PlanOpenings } from './plan-openings'

function drawnMeshes(renderer: RendererLike, hidden: ReadonlySet<number> | null | undefined, keep: (ifcType: string | undefined) => boolean): MeshData[] {
  const meshes: MeshData[] = []
  renderer.getScene().forEachMeshData((mesh) => {
    if (!hidden?.has(mesh.expressId) && keep(mesh.ifcType)) meshes.push(mesh)
  })
  return meshes
}

/** The plan at a cut height of what the viewer shows: cut, projection, door swings, window frames and stair arrows. */
export async function drawPlan(
  renderer: RendererLike,
  cutMetres: number,
  hidden: ReadonlySet<number> | null | undefined,
  openings: PlanOpenings | null
): Promise<Drawing2D> {
  const { generateFloorPlan } = await import('@ifc-lite/drawing-2d')
  return generateFloorPlan(drawnMeshes(renderer, hidden, (ifcType) => !isVolume(ifcType)), cutMetres, { useGPU: false, includeHiddenLines: false, openingSymbols: true, stairArrows: true, openings: openings ?? undefined })
}

/** The leaf and swing of each door the cut passes through, in plan coordinates (x, render z). */
export async function drawDoorSwings(
  renderer: RendererLike,
  cutMetres: number,
  shown: { hidden?: ReadonlySet<number> | null; isolated?: ReadonlySet<number> | null },
  openings: PlanOpenings | null
): Promise<Line2D[]> {
  const doors = drawnMeshes(renderer, shown.hidden, (ifcType) => /DOOR/i.test(ifcType ?? '')).filter(
    (mesh) => !shown.isolated || shown.isolated.has(mesh.expressId)
  )
  if (doors.length === 0) return []
  const { generateFloorPlan } = await import('@ifc-lite/drawing-2d')
  const drawing = await generateFloorPlan(doors, cutMetres, { useGPU: false, includeHiddenLines: false, openingSymbols: true, openings: openings ?? undefined })
  return (drawing.planSymbols ?? []).filter((symbol) => symbol.kind === 'door').flatMap((symbol) => symbol.lines)
}

/** The building section the viewer shows: what the plane cuts, and everything behind it on the kept side as far as the model goes. */
export async function drawSection(
  renderer: RendererLike,
  section: { axis: 'x' | 'z'; atMetres: number; flipped: boolean },
  shown: { hidden?: ReadonlySet<number> | null; isolated?: ReadonlySet<number> | null }
): Promise<Drawing2D> {
  const { Drawing2DGenerator, createSectionConfig } = await import('@ifc-lite/drawing-2d')
  const extent = extentOf(renderer.getModelBounds(), section.axis)
  const depth = extent ? Math.max(extent.maxMetres - extent.minMetres, 1) : 100
  const config = createSectionConfig(section.axis, section.atMetres, { projectionBelowDepth: depth, projectionAboveDepth: 0, scale: 100 })
  const generator = new Drawing2DGenerator()
  try {
    await generator.initialize()
    const meshes = drawnMeshes(renderer, shown.hidden, (ifcType) => !isVolume(ifcType)).filter((mesh) => !shown.isolated || shown.isolated.has(mesh.expressId))
    return await generator.generate(meshes, { ...config, plane: { ...config.plane, flipped: section.flipped } }, { useGPU: false, includeHiddenLines: false })
  } finally {
    generator.dispose()
  }
}
