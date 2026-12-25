import type { BimElement } from '@/lib/bim/types'

export const HOUSE_MODEL = { id: 'e1f2a3b4-5c6d-4e7f-8a9b-0c1d2e3f4a5b', filename: 'Musterhaus.ifc' }

export type HouseElement = Pick<BimElement, 'globalId' | 'name' | 'ifcType' | 'storeyName' | 'typeName' | 'materials' | 'properties' | 'quantities'>

/** A real model as the server hands it over: its drawn parts in base64, and its elements. */
export interface DrawnHouse {
  parts: string[]
  elements: HouseElement[]
}

const verdictsOn = (elements: readonly HouseElement[], reading: string, status: 'fail' | 'undecidable') =>
  elements.map(({ globalId, name, storeyName }) => ({ globalId, name, storeyName, status, reading }))

export function checkedHouse({ elements }: DrawnHouse) {
  const of = (type: RegExp) => elements.filter((element) => type.test(element.ifcType))
  const doors = of(/^IfcDoor/)
  const walls = of(/^IfcWall/).slice(0, 2)
  const rule = (fields: object) => ({ 'richtlinie': 'OIB-Richtlinie 4, Ausgabe 2023', applicable: true, passed: 0, failed: 0, undecidable: 0, failures: [], unknowns: [], ...fields })
  return {
    op: 'compliance',
    model: HOUSE_MODEL,
    summary: '',
    compliance: [
      rule({ clause: 'Pkt. 2.6.1', titleDe: 'Lichte Durchgangsbreite von Türen', thresholdDe: 'mindestens 80 cm', failed: doors.length, failures: verdictsOn(doors, '76 cm', 'fail') }),
      rule({ 'richtlinie': 'OIB-Richtlinie 6, Ausgabe 2023', clause: 'Pkt. 4.4.1', titleDe: 'Wärmedurchgang der Außenwände', thresholdDe: 'höchstens 0,35 W/m²K', undecidable: walls.length, unknowns: verdictsOn(walls, 'Kein U-Wert im Modell', 'undecidable') }),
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
