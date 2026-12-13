/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { focusRegionOf } from './canvas-bridge'

describe('focusRegionOf', () => {
  it('sends a drawn frame as its four corners, clockwise from top left', () => {
    expect(focusRegionOf({ page: 2, x: 0.1, y: 0.25, w: 0.5, h: 0.5, annotation_id: 'a' })).toEqual({
      page: 2,
      points: [
        [0.1, 0.25],
        [0.6, 0.25],
        [0.6, 0.75],
        [0.1, 0.75],
      ],
      annotation_id: 'a',
    })
  })

  it('keeps every corner on its page when rounding overshot the edge', () => {
    const region = focusRegionOf({ page: 2, x: 0.8001, y: 0.25, w: 0.2, h: 0.75004 })

    for (const [x, y] of region.points) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
    }
    expect(region).not.toHaveProperty('annotation_id')
  })
})
