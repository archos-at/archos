/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { isMinor, NO_VISIBLE_CHANGE, parseRevisionVisualChanges, worthALook } from './revision-compare-types'

const REGION = { page: 1, x: 0.2, y: 0.3, w: 0.1, h: 0.25, label: 'Wand verschoben' }

describe('parseRevisionVisualChanges', () => {
  it.each([null, undefined, 'x', 3, [], {}, { regions: 'x', summary: 4 }])('reads %j as no visible change', (raw) => {
    expect(parseRevisionVisualChanges(raw)).toEqual({ regions: [], summary: [NO_VISIBLE_CHANGE] })
  })

  it('keeps sentences when no box survives, and boxes when no sentence comes', () => {
    expect(parseRevisionVisualChanges({ regions: [{ ...REGION, w: 0 }], summary: ['Index B auf C.'] })).toEqual({
      regions: [],
      summary: ['Index B auf C.'],
    })
    expect(parseRevisionVisualChanges({ regions: [REGION], summary: [] })).toEqual({ regions: [REGION], summary: [] })
  })

  it.each([
    ['x past the page', { ...REGION, x: 1.2 }],
    ['a negative y', { ...REGION, y: -0.1 }],
    ['an empty width', { ...REGION, w: 0 }],
    ['text as a coordinate', { ...REGION, h: '0.2' }],
    ['a blank label', { ...REGION, label: '  ' }],
    ['page 0', { ...REGION, page: 0 }],
    ['a missing field', { page: 1, x: 0.1, y: 0.1, w: 0.1, label: 'a' }],
  ])('drops a region with %s', (_name, bad) => {
    expect(parseRevisionVisualChanges({ regions: [bad, REGION], summary: ['s'] }).regions).toEqual([REGION])
  })

  it('keeps what the decision model saw, and a place it misread stays without it', () => {
    const parsed = parseRevisionVisualChanges({
      regions: [
        { ...REGION, triage: { kind: 'opening', sure: 0.9, matters: 0.95 } },
        { ...REGION, triage: { kind: 'poetry', sure: 0.9, matters: 0.2 } },
        { ...REGION, triage: { kind: 'graphics', sure: 0.8, matters: 0.1 } },
      ],
      summary: ['s'],
    })

    expect(parsed.regions.map((region) => region.triage)).toEqual([
      { kind: 'opening', sure: 0.9, matters: 0.95 },
      undefined,
      { kind: 'graphics', sure: 0.8, matters: 0.1 },
    ])
    expect(parsed.regions.map(isMinor)).toEqual([false, false, true])
  })

  it("keeps each tagged opening of a consultant's plan with what the other plan draws at its place", () => {
    const wall = { page: 1, x: 0.39, y: 0.39, w: 0.003, h: 0.034, tag: 'WD 05', size: '100/210', side: 'older', counterpart: 'wall' }
    const parsed = parseRevisionVisualChanges({
      method: 'geometry',
      regions: [REGION],
      summary: ['s'],
      openings: [wall, { ...wall, tag: 'WD 01', counterpart: 'opening' }, { ...wall, counterpart: 'door' }, { ...wall, tag: '' }],
    })

    expect(parsed.openings).toEqual([wall, { ...wall, tag: 'WD 01', counterpart: 'opening' }])
  })

  it('keeps each measured move with its shift on the sheet, and in metres only where the scale held', () => {
    const door = {
      page: 1,
      before: { x: 0.262, y: 0.534, w: 0.017, h: 0.024 },
      after: { x: 0.288, y: 0.534, w: 0.017, h: 0.024 },
      shift_mm: { x: 11, y: 0 },
      shift_m: { x: 1.1, y: 0 },
      scale: 100,
    }
    const unscaled = { ...door, shift_m: null, scale: null }
    const parsed = parseRevisionVisualChanges({
      method: 'geometry',
      regions: [REGION],
      summary: ['s'],
      moves: [door, unscaled, { ...door, after: { x: 1.4, y: 0, w: 0.1, h: 0.1 } }, { ...door, shift_mm: { x: 'far', y: 0 } }, { ...door, scale: -1 }],
    })

    expect(parsed.moves).toEqual([door, unscaled])
  })

  it('reads no moves from a picture comparison', () => {
    expect(parseRevisionVisualChanges({ regions: [REGION], summary: ['s'], moves: [{ page: 1 }] }).moves).toBeUndefined()
  })

  it('bounds the boxes and the sentences', () => {
    const parsed = parseRevisionVisualChanges({
      regions: Array.from({ length: 40 }, () => REGION),
      summary: Array.from({ length: 40 }, (_, index) => `Satz ${index}`),
    })

    expect(parsed.regions).toHaveLength(12)
    expect(parsed.summary).toHaveLength(8)
  })
})

describe('worthALook', () => {
  const small = { triage: { kind: 'sheet' as const, sure: 0.9, matters: 0.1 } }
  const big = { triage: { kind: 'dimension' as const, sure: 0.9, matters: 0.9 } }

  it('leaves out the small changes and says how many there are', () => {
    expect(worthALook([small, big, small], (item) => item)).toEqual({ worth: [big], minor: 2 })
  })

  it('keeps them where nothing else changed', () => {
    expect(worthALook([small], (item) => item)).toEqual({ worth: [small], minor: 0 })
  })
})
