// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { measureResponseSchema, type TapeCount, type TapeRooms } from '@/lib/drawing-tape/wire'
import { boundsOfBoxes, counted, hitsWithin, roomAt, toCheck, symbolAt, symbolCountOf, traceClose, traceDrag, traceShape, type ShareBox } from './sheet-pointing'

const SIZE = { width: 1000, height: 1000 }

const square = (x: number, y: number, side: number): Array<[number, number]> => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
]

const ROOMS = {
  rooms: [
    { points: square(0, 0, 0.8), labelAt: [0.4, 0.4], stamp: [], printedArea: null, stampsInside: 0 },
    { points: square(0.1, 0.1, 0.2), labelAt: [0.2, 0.2], stamp: [], printedArea: null, stampsInside: 0 },
    { points: [], labelAt: [0.9, 0.9], stamp: [], printedArea: null, stampsInside: 0 },
  ],
  scales: [],
  capped: false,
} as unknown as TapeRooms

const countOf = (answer: unknown): TapeCount => {
  const parsed = measureResponseSchema.parse({ count: answer })
  if (!('count' in parsed)) throw new Error('not a count')
  return parsed.count
}

describe('what a click on the sheet points at', () => {
  it('picks the smallest room that holds the point', () => {
    expect(roomAt(ROOMS, [0.15, 0.15])).toBe(1)
    expect(roomAt(ROOMS, [0.6, 0.6])).toBe(0)
  })

  it('finds no room outside every outline, nor in a room whose walls do not close', () => {
    expect(roomAt(ROOMS, [0.9, 0.9])).toBeNull()
    expect(roomAt(null, [0.1, 0.1])).toBeNull()
  })

  it('takes three short strokes close together for a symbol and boxes them', () => {
    const segments = [0.5, 0.5, 0.51, 0.5, 0.51, 0.5, 0.51, 0.51, 0.51, 0.51, 0.5, 0.51]
    expect(symbolAt(segments, [0.505, 0.505], SIZE)).toEqual([0.5, 0.5, expect.closeTo(0.01), expect.closeTo(0.01)])
  })

  it('takes a long wall for no symbol', () => {
    const wall = [0.1, 0.5, 0.9, 0.5, 0.1, 0.5005, 0.9, 0.5005, 0.1, 0.501, 0.9, 0.501]
    expect(symbolAt(wall, [0.5, 0.5], SIZE)).toBeNull()
  })
})

describe('a count as the sheet shows it', () => {
  const door: ShareBox = [0.1, 0.1, 0.02, 0.02]
  const answer = {
    total: 2,
    withExample: 3,
    example: door,
    boxes: [
      [0.3, 0.1, 0.02, 0.02],
      [0.6, 0.6, 0.02, 0.02],
    ],
    unsure: [[0.8, 0.8, 0.02, 0.02]],
    symbol: { kind: 'door', sure: 0.9, meaning: null },
    kinds: [
      { kind: 'door', found: 4 },
      { kind: 'window', found: 4 },
    ],
  }

  it('lists the symbol pointed at first, then the sure places, then the unsure ones, and keeps the kinds the page names', () => {
    const count = symbolCountOf(countOf(answer))
    expect(count.kind).toBe('door')
    expect(count.hits.map((hit) => hit.sure)).toEqual([true, true, true, false])
    expect(count.kinds).toEqual([
      { kind: 'door', found: 4 },
      { kind: 'window', found: 4 },
    ])
  })

  it('never counts the symbol pointed at when it is a legend’s sample, and says what was not looked at', () => {
    const count = symbolCountOf(countOf({ ...answer, withExample: 2, exampleInLegend: true, notLookedAt: 2, leftOut: 5 }))
    expect(count.hits.map((hit) => hit.box)).not.toContainEqual(door)
    expect(count.hits).toHaveLength(3)
    expect([count.exampleInLegend, count.notLookedAt, count.leftOut]).toEqual([true, 2, 5])
  })

  it('shows no example when the kind was named in words', () => {
    const count = symbolCountOf(countOf({ ...answer, example: null, lookedFor: 'doors' }))
    expect(count.hits).toHaveLength(3)
    expect(count.lookedFor).toBe('doors')
  })

  it('keeps to the area, leaves out what the person removed and counts what they kept', () => {
    const count = symbolCountOf(countOf(answer))
    expect(hitsWithin(count, [0, 0, 0.5, 0.5], new Set(), new Set())).toHaveLength(2)
    const decided = hitsWithin(count, null, new Set([1]), new Set([3]))
    expect(decided.map((hit) => [hit.index, hit.sure])).toEqual([
      [0, true],
      [2, true],
      [3, true],
    ])
  })

  it('numbers the places to check and keeps each number while the others are decided', () => {
    const count = symbolCountOf(countOf({ ...answer, unsure: [[0.7, 0.7, 0.02, 0.02], [0.8, 0.8, 0.02, 0.02], [0.9, 0.9, 0.02, 0.02]] }))
    const open = hitsWithin(count, null, new Set(), new Set())
    expect(toCheck(open).map((hit) => hit.place)).toEqual([1, 2, 3])
    const decided = hitsWithin(count, null, new Set([3]), new Set([4]))
    expect(toCheck(decided).map((hit) => hit.place)).toEqual([3])
    expect(counted(decided).filter((hit) => hit.accepted).map((hit) => hit.place)).toEqual([2])
  })

  it('bounds the places counted, never the whole page', () => {
    expect(boundsOfBoxes([])).toBeNull()
    const [x, y, w, h] = boundsOfBoxes([[0.1, 0.1, 0.02, 0.02], [0.6, 0.5, 0.02, 0.02]]) ?? []
    expect([x, y, +(w ?? 0).toFixed(2), +(h ?? 0).toFixed(2)]).toEqual([0.1, 0.1, 0.52, 0.42])
  })
})

describe('measuring by dragging', () => {
  it('starts a distance, goes on from its end into a path and closes on its start into an area', () => {
    let trace = traceDrag(null, 1, [0.1, 0.1], [0.5, 0.1], SIZE)
    expect(traceShape(trace)).toBe('line')
    trace = traceDrag(trace, 1, [0.501, 0.1], [0.5, 0.5], SIZE)
    expect(traceShape(trace)).toBe('path')
    trace = traceDrag(trace, 1, [0.5, 0.5], [0.1, 0.5], SIZE)
    trace = traceDrag(trace, 1, [0.1, 0.5], [0.1, 0.101], SIZE)
    expect(trace.closed).toBe(true)
    expect(traceShape(trace)).toBe('polygon')
  })

  it('starts afresh when the drag begins away from the end', () => {
    const first = traceDrag(null, 1, [0.1, 0.1], [0.5, 0.1], SIZE)
    expect(traceDrag(first, 1, [0.8, 0.8], [0.9, 0.9], SIZE).points).toEqual([
      [0.8, 0.8],
      [0.9, 0.9],
    ])
  })

  it('closes with a click on the first point once there are three', () => {
    const open = { page: 1, points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] as Array<[number, number]>, closed: false }
    expect(traceClose(open, 1, [0.1005, 0.1], SIZE)?.closed).toBe(true)
    expect(traceClose(open, 2, [0.1, 0.1], SIZE)).toBeNull()
  })
})
