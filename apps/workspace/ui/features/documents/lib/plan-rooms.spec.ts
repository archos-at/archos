// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import {
  areaInDoubt,
  areaWhileMoving,
  explainedByScale,
  roomAt,
  roomLines,
  roomTitle,
  scaleDoubt,
  stampOf,
  type Place,
} from './plan-rooms'

const square = (x: number, y: number, size: number): [number, number][] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
]

const measurement = (value: number, overrides: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'estimated',
  scaleRatio: 100,
  printed: null,
  printedCheck: null,
  verdict: null,
  reasons: [],
  points: [],
  ...overrides,
})

const room = (overrides: Partial<RoomView> = {}): RoomView => ({
  id: 'room-1',
  page: 1,
  label: null,
  name: null,
  use: null,
  points: square(0.1, 0.1, 0.3),
  labelAt: [0.25, 0.25],
  method: 'walls',
  alternative: [],
  stamp: [],
  printedArea: null,
  stampsInside: 0,
  measurement: measurement(20),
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

const stamped = (measured: number, printed: string, perimeter: number | null = null) =>
  room({ measurement: measurement(measured, { perimeter }), printedArea: printed })

const words = { unnamed: (number: number) => `Room ${number}`, use: (use: string) => `use:${use}` }

describe('scaleDoubt', () => {
  it('names the scale three room stamps agree on when the misfit grows with the area', () => {
    const doubt = scaleDoubt([stamped(20, '20,52 m²'), stamped(30, '30,79 m²'), stamped(12, '12,31 m²')])
    expect(doubt.kind).toBe('stamps')
    if (doubt.kind !== 'stamps') return
    expect(doubt.printed).toBe(100)
    expect(doubt.ratio).toBeCloseTo(101.3, 1)
  })

  it('names no scale when the misfit follows the perimeter: the outlines, not the scale, are off', () => {
    const wall = 0.12
    const off = (measured: number, perimeter: number) => stamped(measured, `${(measured + wall * perimeter).toFixed(2).replace('.', ',')} m²`, perimeter)
    const doubt = scaleDoubt([off(4, 8), off(30, 22), off(9, 12), off(60, 31)])
    expect(doubt.kind).toBe('unchecked')
  })

  it('needs three stamps before it names a scale', () => {
    expect(scaleDoubt([stamped(20, '20,52 m²'), stamped(30, '30,79 m²')])).toEqual({ kind: 'unchecked', printed: 100 })
  })

  it('trusts the title block when most stamps hold it', () => {
    const doubt = scaleDoubt([stamped(20, '20,00 m²'), stamped(30, '30,00 m²'), stamped(12, '12,00 m²'), stamped(15, '15,40 m²')])
    expect(doubt).toEqual({ kind: 'sure' })
  })

  it('is sure once a scale was confirmed, and says none was found when every area is assumed', () => {
    expect(scaleDoubt([room({ measurement: measurement(20, { scaleState: 'verified' }) })])).toEqual({ kind: 'sure' })
    expect(scaleDoubt([room({ measurement: measurement(20, { scaleState: 'uncalibrated', scaleRatio: null }) })])).toEqual({ kind: 'none' })
  })

  it('weighs only the estimated rooms: one confirmed room does not vouch for the rest of the page', () => {
    const confirmed = room({ id: 'room-0', measurement: measurement(25, { scaleState: 'verified' }) })
    const doubt = scaleDoubt([confirmed, stamped(20, '20,52 m²'), stamped(30, '30,79 m²'), stamped(12, '12,31 m²')])
    expect(doubt.kind).toBe('stamps')
    expect(areaInDoubt(confirmed, doubt)).toBe(false)
    expect(areaInDoubt(stamped(20, '20,52 m²'), doubt)).toBe(true)
  })
})

describe('explainedByScale', () => {
  const doubt = { kind: 'stamps', printed: 100, ratio: 101.3 } as const

  it('explains a stamp the area agrees with once scaled, at the stamp’s own rounding', () => {
    expect(explainedByScale(stamped(2.01, '2,1 m²'), doubt)).toBe(true)
  })

  it('leaves a stamp the scaled area still misses beyond its rounding', () => {
    expect(explainedByScale(stamped(117.427, '120,00 m²'), doubt)).toBe(false)
  })

  it('explains nothing on a confirmed scale', () => {
    expect(explainedByScale(room({ measurement: measurement(2.01, { scaleState: 'verified' }), printedArea: '2,1 m²' }), doubt)).toBe(false)
  })
})

describe('roomLines', () => {
  it('lists the rooms of the pages read, with no area on a page whose scale changed', () => {
    const lines = roomLines([
      page([
        room({ measurement: measurement(20) }),
        room({ id: 'room-2', use: 'balcony', measurement: measurement(6) }),
      ]),
      page([room({ id: 'room-5', page: 2, measurement: measurement(11) })], { page: 2, stale: true }),
      page([room({ id: 'room-6', page: 3 })], { page: 3, state: 'reading' }),
    ])
    expect(lines.map((line) => [line.room.id, line.area, line.outdoor])).toEqual([
      ['room-1', 20, false],
      ['room-2', 6, true],
      ['room-5', null, false],
    ])
  })
})

describe('roomTitle', () => {
  it('reads number and name together, else the stamp, else the use, else a count', () => {
    expect(roomTitle(room({ label: '1.01', name: 'Küche' }), 0, words)).toBe('1.01 Küche')
    expect(roomTitle(room({ label: '1.01', name: '1.01 Küche' }), 0, words)).toBe('1.01 Küche')
    expect(roomTitle(room({ stamp: ['WC', '2,10 m²'], printedArea: '2,10 m²' }), 0, words)).toBe('WC')
    expect(roomTitle(room({ use: 'storage' }), 0, words)).toBe('use:storage')
    expect(roomTitle(room(), 2, words)).toBe('Room 3')
  })
})

describe('stampOf', () => {
  it('differs only beyond what the stamp’s own rounding allows', () => {
    expect(stampOf(room({ printedArea: '24,10 m²', measurement: measurement(24.104) }))).toEqual({ text: '24,10 m²', differs: false })
    expect(stampOf(room({ printedArea: '24,1 m²', measurement: measurement(24.14) }))).toEqual({ text: '24,1 m²', differs: false })
    expect(stampOf(room({ printedArea: '24,10 m²', measurement: measurement(23.5) }))).toEqual({ text: '24,10 m²', differs: true })
    expect(stampOf(room({ printedArea: null }))).toBeNull()
  })
})

describe('the plan under the pointer', () => {
  it('finds the smallest room that holds the point', () => {
    const hall = room({ id: 'hall', points: square(0, 0, 0.8) })
    const closet = room({ id: 'closet', points: square(0.1, 0.1, 0.1) })
    expect(roomAt([hall, closet], [0.15, 0.15])?.id).toBe('closet')
    expect(roomAt([hall, closet], [0.5, 0.5])?.id).toBe('hall')
    expect(roomAt([hall, closet], [0.9, 0.9])).toBeNull()
  })

  it('scales the measured area with the outline while a corner moves', () => {
    const moved: Place[] = [[0.1, 0.1], [0.55, 0.1], [0.55, 0.4], [0.1, 0.4]]
    expect(areaWhileMoving(room({ measurement: measurement(20) }), moved)).toBeCloseTo(30, 6)
  })
})
