// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { scaleBar } from './plan-scale'

describe('scaleBar', () => {
  it('picks the longest round length that fits', () => {
    expect(scaleBar(25)).toEqual({ metres: 2, pixels: 50 })
    expect(scaleBar(10)).toEqual({ metres: 10, pixels: 100 })
    expect(scaleBar(3)).toEqual({ metres: 20, pixels: 60 })
    expect(scaleBar(0.5)).toEqual({ metres: 200, pixels: 100 })
  })

  it('goes below a metre when zoomed in close', () => {
    expect(scaleBar(400)).toEqual({ metres: 0.2, pixels: 80 })
  })

  it('draws nothing without a scale', () => {
    expect(scaleBar(null)).toBeNull()
    expect(scaleBar(0)).toBeNull()
    expect(scaleBar(Number.NaN)).toBeNull()
  })
})
