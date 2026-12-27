import type { BimElement } from '@/lib/bim/types'

export const HOUSE_MODEL = { id: 'e1f2a3b4-5c6d-4e7f-8a9b-0c1d2e3f4a5b', filename: 'Musterhaus.ifc' }

export type HouseElement = Pick<BimElement, 'globalId' | 'name' | 'ifcType' | 'storeyName' | 'typeName' | 'materials' | 'properties' | 'quantities'>

/** A real model as the server hands it over: its drawn parts in base64, and its elements. */
export interface DrawnHouse {
  parts: string[]
  elements: HouseElement[]
}

const named = ({ globalId, name, storeyName }: HouseElement) => ({ globalId, name, storeyName })

export function checkedHouse({ elements }: DrawnHouse) {
  const of = (type: RegExp) => elements.filter((element) => type.test(element.ifcType)).map(named)
  const doors = of(/^IfcDoor/)
  const walls = of(/^IfcWall/).slice(0, 2)
  const subject = (fields: object) => ({ read: 0, unread: 0, readings: [], unknowns: [], truncated: false, missing: [], ...fields })
  return {
    op: 'compliance',
    model: HOUSE_MODEL,
    summary: '',
    compliance: [
      subject({ titleDe: 'Türen: lichte Durchgangsbreite', read: doors.length, readings: [{ reading: 'Lichte Durchgangsbreite 0,76 m', total: doors.length, elements: doors }] }),
      subject({ titleDe: 'Außenwände: Wärmedurchgangskoeffizient', unread: walls.length, unknowns: walls.map((wall) => ({ ...wall, reading: 'Kein U-Wert am Bauteil hinterlegt' })) }),
    ],
  }
}

export function roomsOfHouse({ elements }: DrawnHouse) {
  const rooms = elements.filter((element) => element.ifcType === 'IfcSpace')
  const names = [...new Set(rooms.map((room) => room.storeyName ?? ''))]
  const areaOf = (index: number) => 12.5 + index * 7.25
  const storeys = names.map((storeyName) => {
    const listed = rooms.flatMap((room, index) => ((room.storeyName ?? '') === storeyName ? [{ globalId: room.globalId, name: room.name ?? 'Raum', netFloorArea: areaOf(index) }] : []))
    return { storeyName, rooms: listed, netFloorArea: listed.reduce((sum, room) => sum + room.netFloorArea, 0) }
  })
  return { op: 'schedule', model: HOUSE_MODEL, summary: '', schedule: { storeys, totals: { rooms: rooms.length, netFloorArea: storeys.reduce((sum, storey) => sum + storey.netFloorArea, 0) } } }
}
