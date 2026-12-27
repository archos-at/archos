import type { WorldBox } from '@/lib/annotations/view-frame'
import type { BimRoomSchedule } from '@/lib/bim/schedule'
import type { Vec3 } from './viewpoint'

export interface RoomStamp {
  globalId: string
  name: string
  area: string | null
}

/** Each room the model publishes, with its net floor area as the file states it; a room without one keeps its name only. */
export function roomStamps(schedule: BimRoomSchedule | null, locale: string): RoomStamp[] {
  if (!schedule) return []
  const number = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const unit = schedule.units.area
  return schedule.storeys.flatMap((storey) =>
    storey.rooms.map((room) => ({
      globalId: room.globalId,
      name: room.name,
      area: room.netFloorArea === null ? null : `${number.format(room.netFloorArea)}${unit ? ` ${unit}` : ''}`,
    }))
  )
}

/** Where a room's stamp stands on the Grundriss: the middle of its footprint at the cut, for a room the cut passes through. */
export function stampAt(box: WorldBox | null, cutMetres: number, slack = 0.05): Vec3 | null {
  if (!box || box.min.y - slack > cutMetres || box.max.y + slack < cutMetres) return null
  return { x: (box.min.x + box.max.x) / 2, y: cutMetres, z: (box.min.z + box.max.z) / 2 }
}
