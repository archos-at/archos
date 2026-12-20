import { describe, expect, it } from 'vitest'
import type { BimViewerElement } from './model-index'
import { drawHiddenIds, pickHiddenIds, volumeIds, quietUnderfoot } from './pick-through'

const element = (expressId: number, ifcType: string): BimViewerElement => ({
  globalId: `g${expressId}`,
  expressId,
  ifcType,
  name: null,
  storeyName: null,
})

describe('picking through rooms and openings', () => {
  const elements = [element(1, 'IfcSlab'), element(2, 'IfcSpace'), element(3, 'IfcOpeningElement'), element(4, 'IfcFurniture')]

  it('knows the rooms and openings of a model', () => {
    expect([...volumeIds(elements)].sort()).toEqual([2, 3])
  })

  it('passes over every room and opening, and over what is hidden, so the pointer lands on the floor it shows', () => {
    expect([...pickHiddenIds(new Set([4]), volumeIds(elements), null)].sort()).toEqual([2, 3, 4])
  })

  it('lets the reader pick a room once only rooms are shown', () => {
    expect([...pickHiddenIds(null, volumeIds(elements), new Set([2]))]).toEqual([])
  })

  it('still looks through the rooms of an isolated storey, which shows its floors and furniture too', () => {
    expect([...pickHiddenIds(null, volumeIds(elements), new Set([1, 2, 4]))].sort()).toEqual([2, 3])
  })

  it('leaves the hidden set it was given as it was', () => {
    const hidden = new Set([4])
    pickHiddenIds(hidden, volumeIds(elements), null)
    expect([...hidden]).toEqual([4])
  })
})

describe('quietUnderfoot', () => {
  it('quiets the floor on the Grundriss only, and nothing that stands on it', () => {
    expect(quietUnderfoot('IfcSlab', true)).toBe(true)
    expect(quietUnderfoot('IfcCovering', true)).toBe(true)
    expect(quietUnderfoot('IfcSlab', false)).toBe(false)
    expect(quietUnderfoot('IfcWall', true)).toBe(false)
    expect(quietUnderfoot('IfcFurnishingElement', true)).toBe(false)
  })
})

describe('drawing rooms and openings', () => {
  const elements = [element(1, 'IfcSlab'), element(2, 'IfcSpace'), element(3, 'IfcOpeningElement')]

  it('leaves the rooms out of the picture, which would tint the floor and flicker on it, but draws a room selected or picked', () => {
    expect([...drawHiddenIds(null, volumeIds(elements), null, [])].sort()).toEqual([2, 3])
    expect([...drawHiddenIds(null, volumeIds(elements), null, [2])]).toEqual([3])
  })

  it('keeps a hidden room hidden even while it is selected', () => {
    expect([...drawHiddenIds(new Set([2]), volumeIds(elements), null, [2])].sort()).toEqual([2, 3])
  })
})
