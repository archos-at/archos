import { describe, expect, it } from 'vitest'
import { labelAnchor, roomLabelAnchor } from './measure-mark-recipe'

describe('where a kept room’s label hangs', () => {
  it('is under the room’s middle, where the drawing prints its stamp, and above its floor', () => {
    expect(roomLabelAnchor([[0, 0], [100, 0], [100, 200], [0, 200]])).toEqual([50, 160])
  })

  it('keeps clear of the floor in a shallow room, and never rises above the middle', () => {
    expect(roomLabelAnchor([[0, 0], [100, 0], [100, 40], [0, 40]])).toEqual([50, 26])
    expect(roomLabelAnchor([[0, 0], [100, 0], [100, 20], [0, 20]])).toEqual([50, 10])
  })

  it('takes the nearest floor under the middle, a pier standing into the room included', () => {
    const [x, y] = roomLabelAnchor([[0, 0], [200, 0], [200, 200], [120, 200], [120, 180], [80, 180], [80, 200], [0, 200]])
    expect(x).toBeCloseTo(100, 6)
    expect(y).toBeCloseTo(147.3, 1)
  })

  it('stays at the middle when no floor lies under it, as in an L whose middle falls outside', () => {
    const room: Array<[number, number]> = [[0, 0], [400, 0], [400, 100], [100, 100], [100, 400], [0, 400]]
    expect(roomLabelAnchor(room)).toEqual(labelAnchor(room, true))
  })
})
