// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { foundTheItem, measuredText, movedChange, regionOf, type ChangeRow } from './narrowing-rows'
import type { KeptReading } from './measure-shapes'

const reading = (value: number, unit: 'm' | 'm2', scaleState: KeptReading['scaleState'] = 'verified'): KeptReading => ({
  value,
  unit,
  low: value,
  high: value,
  provenance: 'vector_verified',
  scaleState,
})

describe('regionOf', () => {
  it('frames a measurement at the box of its points', () => {
    const box = regionOf({ shape: 'polygon', x: 0.2, y: 0.3, w: null, h: null, points: [[0.2, 0.3], [0.5, 0.3], [0.5, 0.6]] })
    expect(box.x).toBeCloseTo(0.2)
    expect(box.y).toBeCloseTo(0.3)
    expect(box.w).toBeCloseTo(0.3)
    expect(box.h).toBeCloseTo(0.3)
  })

  it('grows a horizontal line to one percent of the page across, around its middle', () => {
    const box = regionOf({ shape: 'line', x: 0.1, y: 0.5, w: null, h: null, points: [[0.1, 0.5], [0.4, 0.5]] })
    expect(box.h).toBeCloseTo(0.01)
    expect(box.y).toBeCloseTo(0.495)
    expect(box.w).toBeCloseTo(0.3)
  })

  it('keeps a grown box on its page at the edge', () => {
    const box = regionOf({ shape: 'line', x: 1, y: 0, w: null, h: null, points: [[1, 0], [1, 0.2]] })
    expect(box.x + box.w).toBeLessThanOrEqual(1.000001)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.w).toBeCloseTo(0.01)
  })

  it('reads a region as its own box', () => {
    expect(regionOf({ shape: 'region', x: 0.1, y: 0.2, w: 0.3, h: 0.4, points: null })).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })
  })
})

describe('measuredText', () => {
  it('writes the value after the shape word a measurement kept as its text', () => {
    expect(measuredText({ body: 'Strecke', reading: reading(3.52, 'm') }, 'Strecke', 'de')).toBe('Strecke 3,52 m')
  })

  it('writes the area after a kept room’s name', () => {
    expect(measuredText({ body: '1.05 Zimmer', reading: reading(13.1, 'm2') }, 'Fläche', 'de')).toBe('1.05 Zimmer: 13,10 m²')
  })

  it('marks a value read on an unconfirmed scale as approximate', () => {
    expect(measuredText({ body: 'Length', reading: reading(2, 'm', 'estimated') }, 'Length', 'en')).toBe('Length ≈ 2.00 m')
  })

  it('leaves a text that carries its value in either language, so a switch of language adds it no second time', () => {
    expect(measuredText({ body: 'Strecke 3.52 m', reading: reading(3.52, 'm') }, 'Strecke', 'de')).toBe('Strecke 3.52 m')
    expect(measuredText({ body: 'Length 3,52 m', reading: reading(3.52, 'm') }, 'Length', 'en')).toBe('Length 3,52 m')
  })

  it('leaves a text that already carries its value, or has none to add', () => {
    expect(measuredText({ body: 'Strecke 3,52 m bis Achse B', reading: reading(3.52, 'm') }, 'Strecke', 'de')).toBe('Strecke 3,52 m bis Achse B')
    expect(measuredText({ body: 'Fluchtweg', reading: null }, 'Strecke', 'de')).toBe('Fluchtweg')
  })

  it('leaves a text with no room for the value as it was, since the reading still holds the value', () => {
    expect(measuredText({ body: 'x'.repeat(2000), reading: reading(1, 'm') }, 'Strecke', 'de')).toBe('x'.repeat(2000))
  })
})

const item: ChangeRow = {
  shape: 'region',
  x: 0.4,
  y: 0.4,
  w: 0.1,
  h: 0.05,
  points: null,
  body: 'Tür 80 → 90 cm\nim Flur',
  change: { revision: 2, guard: 'dimension', kind: 'value', area: 'Flur', before: '80', after: '90', beforeBox: { x: 0.39, y: 0.4, w: 0.1, h: 0.05 } },
  foundIn: 'cmp-1',
  foundAt: 3,
}

describe('foundTheItem', () => {
  const found = { newerBox: { x: 0.4, y: 0.4, w: 0.1, h: 0.05 }, move: null, figures: [{ kind: 'changed', before: '80', after: '90' }] }

  it('knows the engine’s change an item was written from by its kind and the box the item took', () => {
    expect(foundTheItem(found, item)).toBe(true)
    expect(foundTheItem({ ...found, newerBox: { ...found.newerBox, w: 0.0001 } }, { ...item, w: 0.0005 })).toBe(true)
  })

  it('takes another change at the same place for another change', () => {
    expect(foundTheItem({ ...found, figures: [] }, item)).toBe(false)
    expect(foundTheItem({ ...found, move: { shift_mm: { x: 1, y: 0 } } }, item)).toBe(false)
    expect(foundTheItem({ ...found, newerBox: { ...found.newerBox, x: 0.7 } }, item)).toBe(false)
    expect(foundTheItem(found, { ...item, change: { ...item.change!, kind: null } })).toBe(false)
  })
})

describe('movedChange', () => {
  it('keeps a change item’s place, words, figures and guard for revision_changes, and no box on the older page it never had', () => {
    expect(movedChange(item)).toEqual({
      comparisonId: 'cmp-1',
      foundAt: 3,
      newerBox: { x: 0.4, y: 0.4, w: 0.1, h: 0.05 },
      olderBox: null,
      kind: 'changed',
      figures: [{ kind: 'changed', before: '80', after: '90' }],
      guard: 'dimension',
      area: 'Flur',
      words: 'Tür 80 → 90 cm',
    })
  })

  it('reads a moved piece as moved and a new figure as added', () => {
    const moved = movedChange({ ...item, change: { ...item.change!, kind: 'moved', before: null, after: '2,40' } })
    expect(moved).toMatchObject({ kind: 'moved', figures: [{ kind: 'added', before: null, after: '2,40' }] })
  })

  it('has nowhere to go without the comparison and the place it was found at', () => {
    expect(movedChange({ ...item, foundIn: null })).toBeNull()
    expect(movedChange({ ...item, foundAt: null })).toBeNull()
    expect(movedChange({ ...item, change: null })).toBeNull()
  })
})
