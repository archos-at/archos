// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { offerSpot } from './plan-frame'

const PILL = { width: 140, height: 30 }

describe('where „Ask · Annotation" stands', () => {
  it('stays inside a 256 px page on a 280 px phone, at its left and right edges', () => {
    const sheet = { width: 256, height: 362 }
    expect(offerSpot({ page: 1, x: 0.02, y: 0.3, w: 0.18, h: 0.1 }, sheet, PILL).left).toBe(0)
    expect(offerSpot({ page: 1, x: 0.85, y: 0.3, w: 0.14, h: 0.1 }, sheet, PILL).left).toBe(256 - 140)
  })

  it('goes below the frame, above it near the foot, and inside it when the frame fills the page', () => {
    const sheet = { width: 1000, height: 1000 }
    expect(offerSpot({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, sheet, PILL).top).toBe(308)
    expect(offerSpot({ page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.18 }, sheet, PILL).top).toBe(800 - 30 - 8)
    expect(offerSpot({ page: 1, x: 0.01, y: 0.01, w: 0.98, h: 0.98 }, sheet, PILL).top).toBe(990 - 30 - 8)
  })
})
