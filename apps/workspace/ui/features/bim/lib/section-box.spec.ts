// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SECTION_BOX_MARGIN_METRES, sectionBoxAround } from './section-box'

describe('sectionBoxAround', () => {
  it('keeps the element and a margin around it, wider for a bigger element', () => {
    const door = sectionBoxAround({ min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 2, z: 0.1 } })
    expect(door?.min).toEqual([-0.5, -0.5, -0.5])
    expect(door?.max).toEqual([1.5, 2.5, 0.6])
    expect(door?.enabled).toBe(true)
  })

  it('still opens a box around a flat element', () => {
    const slab = sectionBoxAround({ min: { x: 0, y: 3, z: 0 }, max: { x: 0, y: 3, z: 0 } })
    expect(slab?.min[1]).toBeCloseTo(3 - SECTION_BOX_MARGIN_METRES)
    expect(slab?.max[1]).toBeCloseTo(3 + SECTION_BOX_MARGIN_METRES)
  })

  it('draws no box for bounds it cannot trust', () => {
    expect(sectionBoxAround(null)).toBeNull()
    expect(sectionBoxAround({ min: { x: Number.NaN, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } })).toBeNull()
    expect(sectionBoxAround({ min: { x: 2, y: 2, z: 2 }, max: { x: 1, y: 1, z: 1 } })).toBeNull()
  })
})
