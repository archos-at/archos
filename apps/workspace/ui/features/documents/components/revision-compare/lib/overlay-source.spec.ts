import { describe, expect, it } from 'vitest'
import { partUnder } from './overlay-source'
import { IDENTITY } from './pages'
import { NEWER_INK, OLDER_INK, openingInks, overlayInks, UNCHANGED_INK } from './tint'

const pixels = (...greys: number[]): Uint8ClampedArray => new Uint8ClampedArray(greys.flatMap((grey) => [grey, grey, grey, 255]))
const at = (data: Uint8ClampedArray, index: number): number[] => [...data.slice(index * 4, index * 4 + 3)]

describe('overlayInks', () => {
  it('greys what both carry and colours what only one does', () => {
    const newer = pixels(0, 255, 0, 255)
    overlayInks(pixels(0, 0, 255, 255), newer, { width: newer.length / 4, height: 1, perUnit: 1 })
    expect([0, 1, 2, 3].map((index) => at(newer, index))).toEqual([[...UNCHANGED_INK], [...OLDER_INK], [...NEWER_INK], [255, 255, 255]])
  })

  it('keeps a half-dark line both carry free of either colour', () => {
    const newer = pixels(128)
    overlayInks(pixels(128), newer, { width: newer.length / 4, height: 1, perUnit: 1 })
    const [r, g, b] = at(newer, 0)
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(8)
  })
})

describe('openingInks', () => {
  it('shows a window set into a hatched wall in one colour, and leaves the wall beside it alone', () => {
    const wall = pixels(0, 0, 0, 0)
    const drawn = pixels(0, 255, 0, 255)
    const inked = drawn.slice()
    overlayInks(wall, inked, { width: 4, height: 1, perUnit: 1 })
    expect(at(inked, 1)).toEqual([...OLDER_INK])
    openingInks(wall, drawn, inked, 4, [{ left: 0, top: 0, right: 3, bottom: 1, ink: NEWER_INK }])
    expect([0, 1, 2, 3].map((index) => at(inked, index))).toEqual([[...UNCHANGED_INK], [...NEWER_INK], [...UNCHANGED_INK], [...OLDER_INK]])
  })
})

describe('partUnder', () => {
  const region = { x: 100, y: 50, width: 200, height: 100 }

  it('is the region itself on an unmoved sheet, cut at its edge', () => {
    expect(partUnder(region, IDENTITY, { width: 250, height: 500 })).toEqual({ x: 100, y: 50, width: 150, height: 100 })
  })

  it('goes back through the alignment', () => {
    expect(partUnder(region, [2, 0, 0, 2, 20, 10], { width: 500, height: 500 })).toEqual({ x: 40, y: 20, width: 100, height: 50 })
  })

  it('is nothing where the sheet does not reach', () => {
    expect(partUnder(region, IDENTITY, { width: 80, height: 500 })).toBeNull()
  })
})
