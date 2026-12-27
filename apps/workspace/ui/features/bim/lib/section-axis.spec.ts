// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { atDepth, depthOf, extentOf, sectionFacing } from './section-axis'

const box = { min: { x: -8, y: -0.5, z: -2 }, max: { x: 6, y: 5, z: 4 } }

describe('sectionFacing', () => {
  it('cuts each elevation through the middle and hides the half towards the camera', () => {
    expect(sectionFacing('south', box)).toEqual({ atMetres: 1, flipped: false, axis: 'z' })
    expect(sectionFacing('north', box)).toEqual({ atMetres: 1, flipped: true, axis: 'z' })
    expect(sectionFacing('east', box)).toEqual({ atMetres: -1, flipped: false, axis: 'x' })
    expect(sectionFacing('west', box)).toEqual({ atMetres: -1, flipped: true, axis: 'x' })
  })

  it('leaves the Grundriss and 3D to the horizontal cut', () => {
    expect(sectionFacing('top', box)).toBeNull()
    expect(sectionFacing('iso', box)).toBeNull()
  })
})

describe('depth of a building section', () => {
  it('counts from the face on the hidden side and back again', () => {
    const extent = extentOf(box, 'z')!
    const south = { atMetres: 1, flipped: false, axis: 'z' } as const
    const north = { ...south, flipped: true }
    expect(depthOf(south, extent)).toBe(3)
    expect(depthOf(north, extent)).toBe(3)
    expect(atDepth(1.5, south, extent)).toBe(2.5)
    expect(atDepth(1.5, north, extent)).toBe(-0.5)
  })
})
