// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type { BimRoomSchedule } from '@/lib/bim/schedule'
import { roomStamps, stampAt } from './room-stamps'

const room = (globalId: string, name: string, netFloorArea: number | null) => ({
  globalId,
  name,
  storeyName: 'EG',
  category: null,
  netFloorArea,
  grossFloorArea: null,
  netVolume: null,
  height: null,
})

const schedule: BimRoomSchedule = {
  storeys: [
    { storeyName: 'EG', elevation: 0, rooms: [room('a', '1 - Wohnen', 51.987), room('b', 'Abstellraum', null)], netFloorArea: 51.99, grossFloorArea: null, netVolume: null, roomsWithoutArea: 1 },
  ],
  totals: { rooms: 2, roomsWithoutArea: 1, netFloorArea: 51.99, grossFloorArea: null, netVolume: null },
  units: { area: 'm²', volume: 'm³', length: 'm' },
}

describe('roomStamps', () => {
  it('stamps each room with its published area and leaves a room without one unnumbered', () => {
    expect(roomStamps(schedule, 'de')).toEqual([
      { globalId: 'a', name: '1 - Wohnen', area: '51,99 m²' },
      { globalId: 'b', name: 'Abstellraum', area: null },
    ])
    expect(roomStamps(null, 'de')).toEqual([])
  })
})

describe('stampAt', () => {
  const box = { min: { x: 0, y: 0, z: -4 }, max: { x: 6, y: 2.5, z: 0 } }

  it('stands in the middle of a room the cut passes through, at the cut', () => {
    expect(stampAt(box, 1)).toEqual({ x: 3, y: 1, z: -2 })
  })

  it('leaves out a room on another storey', () => {
    expect(stampAt(box, 3.8)).toBeNull()
    expect(stampAt(null, 1)).toBeNull()
  })
})
