import { describe, expect, it } from 'vitest'
import type { TapeRooms } from '@/lib/drawing-tape/wire'
import { differenceNumbers, type Finding } from './room-schedule-findings'
import { sheetReadingOf } from './sheet-reading'

const room = (printedArea: string | null) => ({
  points: [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  labelAt: [0.5, 0.5],
  stamp: ['1.01'],
  printedArea,
  stampsInside: 1,
  reading: null,
})

const ROOMS = { rooms: [room('12,00 m²'), room(null)], scales: [{ ratio: 100, basis: 'scale_note' }], capped: false } as unknown as TapeRooms
const TARGETS = { scan: false, scales: [] }

describe('what the read strip says', () => {
  it('waits while the rooms are read', () => {
    expect(sheetReadingOf({ rooms: null, roomsPhase: 'detecting', targets: TARGETS })).toEqual({ state: 'reading' })
  })

  it('names the rooms, the printed areas, the scale and the symbols counted', () => {
    const reading = sheetReadingOf({ rooms: ROOMS, roomsPhase: 'found', targets: TARGETS, symbols: [{ kind: 'door', words: null, count: 6 }, { kind: 'wc', words: null, count: 0 }] })
    expect(reading).toEqual({ state: 'read', scan: false, rooms: 2, printedAreas: 1, symbols: [{ kind: 'door', words: null, count: 6 }], scaleRatio: 100 })
  })

  it('says a scan is a scan', () => {
    const reading = sheetReadingOf({ rooms: ROOMS, roomsPhase: 'found', targets: { scan: true, scales: [] } })
    expect(reading.state === 'read' && reading.scan).toBe(true)
  })
})

describe('numbering the differences of a room list', () => {
  const finding = (key: string, group: Finding['group'], placed = true): Finding => ({
    key,
    group,
    number: null,
    name: null,
    plan: placed ? ({ source: 'd', page: 1, box: [0, 0, 0.1, 0.1] } as Finding['plan']) : null,
    row: null,
    compared: null,
    rows: [],
  })

  it('numbers what differs first, skips matches and what has no place on the sheet', () => {
    const numbers = differenceNumbers([
      finding('m', 'matches'),
      finding('u', 'undecided'),
      finding('d', 'differs'),
      finding('l', 'only_in_schedule', false),
    ])
    expect([...numbers.entries()]).toEqual([
      ['d', 1],
      ['u', 2],
    ])
  })
})
