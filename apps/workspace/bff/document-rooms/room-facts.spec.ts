/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { printedArea, roomTotals } from './room-facts'
import type { RoomPageView, RoomView } from './wire'

const measurement = (value: number): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  printedCheck: null,
  verdict: null,
  reasons: [],
  points: [],
})

const room = (id: string, overrides: Partial<RoomView> = {}): RoomView => ({
  id,
  page: 1,
  label: null,
  name: null,
  use: null,
  points: [],
  labelAt: [0.5, 0.5],
  method: 'walls',
  alternative: [],
  stamp: [],
  printedArea: null,
  stampsInside: 0,
  measurement: measurement(10.004),
  noNumber: null,
  revision: 1,
  correction: null,
  ...overrides,
})

const page = (rooms: RoomView[], overrides: Partial<RoomPageView> = {}): RoomPageView => ({
  page: 1,
  state: 'read',
  stale: false,
  scales: [],
  read: true,
  capped: false,
  reason: null,
  readAt: null,
  retryAt: null,
  rooms,
  ...overrides,
})

describe('roomTotals', () => {
  it('adds the rounded areas, as the Excel room list does', () => {
    expect(roomTotals([page([room('a'), room('b')])]).sum).toBe(20)
  })

  it('keeps outdoor areas apart, and outdoor rooms and a stale page’s rooms out of the rooms without area', () => {
    const totals = roomTotals([
      page([
        room('a', { printedArea: '10,00 m²' }),
        room('b', { use: 'terrace', measurement: measurement(8) }),
        room('c', { name: 'Balkon', measurement: null }),
        room('d', { measurement: null }),
      ]),
      page([room('e', { page: 2, printedArea: '12,00 m²' })], { page: 2, stale: true }),
      page([room('f', { page: 3 })], { page: 3, state: 'failed' }),
    ])
    expect(totals).toEqual({
      pages: 2,
      rooms: 5,
      sum: 10,
      measured: 1,
      outdoorSum: 8,
      outdoorRooms: 2,
      withoutArea: 1,
      stamps: 1,
      stampsFit: 1,
    })
  })
})

describe('printedArea', () => {
  it.each([
    ['1.234,56 m²', 1234.56],
    ["1'234.56 m²", 1234.56],
    ['F: 1 234,56 m²', 1234.56],
    ['23.456 m²', 23.456],
  ])('reads %s with its thousands', (printed, value) => {
    expect(printedArea({ printedArea: printed })?.value).toBe(value)
  })

  it.each(['Büro 1 105,23 m²', '1.250 m²'])('reads no number out of %s, which can mean two', (printed) => {
    expect(printedArea({ printedArea: printed })).toBeNull()
  })
})
