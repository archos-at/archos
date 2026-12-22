// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cutOverFloor, groundLevel, heightAboveFloor, modeOf, modelCamera, planCamera } from './plan-mode'

const level = (name: string, elevation: number | null) => ({ name, elevation, elementCount: 1 })

describe('the storey a plan opens on', () => {
  it('is the one at ±0, not the basement or the foundation', () => {
    expect(groundLevel([level('DG', 6.4), level('OG', 3.2), level('EG', 0), level('UG', -3), level('Fundament', -3.6)])).toBe('EG')
  })

  it('takes a ground floor set a little high, and the lowest storey when every floor is up the hill', () => {
    expect(groundLevel([level('OG', 3.2), level('EG', 0.3)])).toBe('EG')
    expect(groundLevel([level('OG', 412.2), level('EG', 409)])).toBe('EG')
    expect(groundLevel([])).toBeNull()
  })
})

describe('a plan', () => {
  it('is a parallel view from above through a cut', () => {
    expect(modeOf(planCamera(1))).toBe('plan')
    expect(modeOf({ view: 'top', orthographic: true, section: null })).toBe('model')
    expect(modelCamera(planCamera(1.4))).toEqual({ view: 'iso', orthographic: false, section: { atMetres: 1.4, flipped: false } })
  })

  it('measures its cut from the storey floor', () => {
    expect(heightAboveFloor({ atMetres: 4.6, flipped: false }, 3.2)).toBe(1.4)
    expect(heightAboveFloor(null, 3.2)).toBeNull()
    expect(cutOverFloor(3.2)).toBe(4.2)
    expect(cutOverFloor(3.2, 1.4)).toBe(4.6)
  })
})
