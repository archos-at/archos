import type { ClipBox } from '@ifc-lite/renderer'

type Corner = { x: number; y: number; z: number }

export const SECTION_BOX_MARGIN_METRES = 0.3
export const SECTION_BOX_MARGIN_SHARE = 0.1

/** The clip box kept around one element: its bounds, opened by a margin so the joints around it stay in view. */
export function sectionBoxAround(bounds: { min: Corner; max: Corner } | null | undefined): ClipBox | null {
  if (!bounds) return null
  const { min, max } = bounds
  const corners = [min.x, min.y, min.z, max.x, max.y, max.z]
  if (!corners.every(Number.isFinite)) return null
  const extent = Math.max(max.x - min.x, max.y - min.y, max.z - min.z)
  if (!(extent >= 0)) return null
  const margin = SECTION_BOX_MARGIN_METRES + SECTION_BOX_MARGIN_SHARE * extent
  return {
    min: [min.x - margin, min.y - margin, min.z - margin],
    max: [max.x + margin, max.y + margin, max.z + margin],
    enabled: true,
  }
}
