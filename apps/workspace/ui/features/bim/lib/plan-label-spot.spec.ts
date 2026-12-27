// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clearSpot } from './plan-label-spot'

const room = { min: { x: 0, y: 0 }, max: { x: 4, y: 4 } }
const size = { width: 1.2, height: 0.5 }
const swing = { start: { x: 1, y: 2.1 }, end: { x: 3, y: 2.1 } }

describe('clearSpot', () => {
  it('keeps the middle of the room when nothing is drawn there', () => {
    expect(clearSpot({ x: 2, y: 2 }, room, size, [])).toEqual({ x: 2, y: 2 })
  })

  it('moves the label just far enough north to clear a line through the middle', () => {
    const spot = clearSpot({ x: 2, y: 2 }, room, size, [swing])
    expect(spot.x).toBe(2)
    expect(spot.y + size.height / 2).toBeLessThan(swing.start.y)
    expect(spot.y).toBeGreaterThan(1.5)
  })

  it('stays inside the room, and in the middle when no spot in it is clear', () => {
    const tiny = { min: { x: 1.3, y: 1.7 }, max: { x: 2.7, y: 2.3 } }
    expect(clearSpot({ x: 2, y: 2 }, tiny, size, [swing])).toEqual({ x: 2, y: 2 })
  })
})
