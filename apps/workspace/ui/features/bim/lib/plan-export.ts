import type { RenderFrameInfo } from '@ifc-lite/geometry/world-frame'
import type { BimViewerElement } from './model-index'
import { stampAt, type RoomStamp } from './room-stamps'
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

export interface PlanRoomLabel {
  name: string
  area: string | null
  /** The middle of the room at the cut, in plan coordinates. */
  at: { x: number; y: number }
  span: { min: { x: number; y: number }; max: { x: number; y: number } }
}

interface RoomBox {
  min: { x: number; y: number; z: number }
  max: { x: number; y: number; z: number }
}

/** A label for each room the cut passes through and the reader has not hidden, standing where its stamp stands on the Grundriss. */
export function planRoomLabels(
  rooms: readonly RoomStamp[],
  elements: readonly BimViewerElement[],
  boxOf: (expressId: number) => RoomBox | null | undefined,
  cutMetres: number,
  hidden: ReadonlySet<number> | null | undefined
): PlanRoomLabel[] {
  const byGlobalId = new Map(elements.map((element) => [element.globalId, element.expressId]))
  return rooms.flatMap((room) => {
    const id = byGlobalId.get(room.globalId)
    if (id === undefined || hidden?.has(id)) return []
    const box = boxOf(id)
    const at = stampAt(box ?? null, cutMetres)
    return at && box
      ? [{ name: room.name, area: room.area, at: { x: at.x, y: at.z }, span: { min: { x: box.min.x, y: box.min.z }, max: { x: box.max.x, y: box.max.z } } }]
      : []
  })
}
