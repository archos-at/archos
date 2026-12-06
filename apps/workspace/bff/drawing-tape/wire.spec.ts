/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { isTapeDocument, measurePath, measureRequestSchema, measureResponseSchema } from './wire'

const accepts = (input: unknown) => measureRequestSchema.safeParse(input).success

describe('what the tape asks', () => {
  it.each([
    ['distance', 2, 2],
    ['path', 2, 60],
    ['area', 3, 60],
    ['snap', 1, 60],
  ] as const)('a %s takes %i to %i points', (operation, fewest, most) => {
    const points = (count: number) => Array.from({ length: count }, (_, index) => [index / 100, 0.5])
    expect(accepts({ page: 1, operation, points: points(fewest) })).toBe(true)
    expect(accepts({ page: 1, operation, points: points(most) })).toBe(true)
    expect(accepts({ page: 1, operation, points: points(fewest - 1) })).toBe(false)
    expect(accepts({ page: 1, operation, points: points(most + 1) })).toBe(false)
  })

  it('takes shares of the page from page 1, and nothing else', () => {
    const distance = { page: 1, operation: 'distance', points: [[0.1, 0.1], [0.2, 0.2]] }
    expect(accepts({ ...distance, page: 0 })).toBe(false)
    expect(accepts({ ...distance, points: [[0.1, 0.1], [1.01, 0.2]] })).toBe(false)
    expect(accepts({ ...distance, threshold_min: 1 })).toBe(false)
  })
})

describe('what the engine answers', () => {
  it('reads an unknown code as other, so a newer engine never breaks this build', () => {
    const answer = measureResponseSchema.parse({
      noNumber: { code: 'something_new', reason: 'r', remedy: 'm', scaleState: null, candidates: [] },
    })
    expect(answer).toEqual({ noNumber: { code: 'other', reason: 'r', remedy: 'm', scaleState: null, candidates: [] } })
  })

  it('refuses an answer that is two things at once', () => {
    const snap = { snap: [] }
    const noNumber = { noNumber: { code: 'other', reason: 'r', remedy: 'm', scaleState: null, candidates: [] } }
    expect(measureResponseSchema.safeParse({ ...snap, ...noNumber }).success).toBe(false)
  })
})

describe('every room of a page', () => {
  it('takes no point at all', () => {
    expect(measureRequestSchema.parse({ page: 1, operation: 'rooms_detected' })).toEqual({
      page: 1,
      operation: 'rooms_detected',
      points: [],
    })
    expect(accepts({ page: 1, operation: 'rooms_detected', points: [[0.5, 0.5]] })).toBe(false)
    expect(accepts({ page: 1, operation: 'snap' })).toBe(false)
  })

  it('reads each room with its outline, stamp and a measurement or no number', () => {
    const noNumber = { code: 'uncalibrated', reason: 'r', remedy: 'm', scaleState: 'uncalibrated', candidates: [] }
    const room = { points: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]], labelAt: [0.15, 0.13], stamp: ['Bath'], printedArea: '7,85 m2', stampsInside: 1, noNumber }
    const rooms = { rooms: [room], scales: [{ ratio: 100, basis: 'an assumed 1:100' }], capped: false }
    expect(measureResponseSchema.parse({ rooms })).toEqual({ rooms })
  })
})

const COUNTED = { unsure: [], suggestions: [], kinds: [], pointed: true }

describe('the room and the count', () => {
  it('takes one point for a room, and for a count an area of two corners, a point at a symbol, both or neither', () => {
    expect(accepts({ page: 1, operation: 'room', points: [[0.5, 0.5]] })).toBe(true)
    expect(accepts({ page: 1, operation: 'room', points: [[0.5, 0.5], [0.6, 0.6]] })).toBe(false)
    expect(accepts({ page: 1, operation: 'count', points: [[0.1, 0.1], [0.2, 0.2]] })).toBe(true)
    expect(accepts({ page: 1, operation: 'count', points: [[0.1, 0.1]] })).toBe(true)
    expect(accepts({ page: 1, operation: 'count', points: [], what: 'doors' })).toBe(true)
    expect(accepts({ page: 1, operation: 'count', points: [[0.1, 0.1], [0.2, 0.2], [0.15, 0.15], [0.1, 0.2]] })).toBe(false)
  })

  it('reads a count with its boxes besides the example, and a refusal that found no room', () => {
    const count = { total: 1, withExample: 2, example: [0.1, 0.1, 0.05, 0.05], boxes: [[0.5, 0.5, 0.05, 0.05]] }
    expect(measureResponseSchema.parse({ count })).toEqual({ count: { ...count, ...COUNTED } })
    const noRoom = { code: 'no_room', reason: 'r', remedy: 'm', scaleState: null, candidates: [] }
    expect(measureResponseSchema.parse({ noNumber: noRoom })).toEqual({ noNumber: noRoom })
  })

  it('reads a count of a kind named in words: no example, its unsure places and what else to count apart', () => {
    const within = [0, 0, 1, 1]
    const count = {
      total: 1,
      withExample: 1,
      example: null,
      boxes: [[0.5, 0.5, 0.05, 0.05]],
      unsure: [[0.7, 0.5, 0.05, 0.05]],
      symbol: null,
      lookedFor: 'doors',
      within,
      suggestions: [{ kind: 'window', found: 4 }],
      read: true,
    }
    expect(measureResponseSchema.parse({ count })).toEqual({ count: { ...count, example: within, pointed: false, kinds: [] } })
  })

  it('reads the kinds the whole page names with their places, and a page read with nothing counted', () => {
    const kinds = [
      { kind: 'Tür', found: 23 },
      { kind: 'Fenster', found: 17 },
    ]
    const read = measureResponseSchema.parse({ count: { total: 0, withExample: 0, example: null, boxes: [], kinds } })
    expect(read).toMatchObject({ count: { total: 0, boxes: [], kinds, pointed: false } })
    const tooMany = Array.from({ length: 41 }, (_, index) => ({ kind: `kind ${index}`, found: 1 }))
    expect(measureResponseSchema.safeParse({ count: { total: 0, withExample: 0, example: null, boxes: [], kinds: tooMany } }).success).toBe(false)
  })

  it('reads a legend’s sample, the places not looked at and the symbols left out, and an engine without them', () => {
    const count = { total: 2, withExample: 2, example: [0.1, 0.1, 0.05, 0.05], boxes: [[0.5, 0.5, 0.05, 0.05], [0.6, 0.5, 0.05, 0.05]], exampleInLegend: true, notLookedAt: 3, leftOut: 12 }
    expect(measureResponseSchema.parse({ count })).toMatchObject({ count: { exampleInLegend: true, notLookedAt: 3, leftOut: 12, pointed: true } })
    const older = measureResponseSchema.parse({ count: { total: 1, withExample: 2, example: [0.1, 0.1, 0.05, 0.05], boxes: [[0.5, 0.5, 0.05, 0.05]] } })
    expect(older).not.toHaveProperty('count.notLookedAt')
  })
})

describe('the example of a count', () => {
  it('sets the example apart from an answer that still counted it among the places', () => {
    const example = [0.1, 0.1, 0.05, 0.05]
    const count = { total: 2, example, boxes: [[0.11, 0.1, 0.04, 0.05], [0.5, 0.5, 0.05, 0.05]] }
    expect(measureResponseSchema.parse({ count })).toEqual({
      count: { total: 1, withExample: 2, example, boxes: [[0.5, 0.5, 0.05, 0.05]], ...COUNTED },
    })
  })

  it('counts the example once more when none of the places is the example', () => {
    const count = { total: 1, example: [0.1, 0.1, 0.05, 0.05], boxes: [[0.5, 0.5, 0.05, 0.05]] }
    expect(measureResponseSchema.parse({ count })).toEqual({ count: { ...count, withExample: 2, ...COUNTED } })
  })
})

describe('which document it reads', () => {
  it('reads a PDF by its file name, and addresses the route by the document’s id', () => {
    expect(isTapeDocument({ filename: 'Grundriss EG.PDF' })).toBe(true)
    expect(isTapeDocument({ filename: 'Lageplan.dxf' })).toBe(false)
    expect(measurePath('a/b')).toBe('/api/documents/a%2Fb/measure')
  })
})
