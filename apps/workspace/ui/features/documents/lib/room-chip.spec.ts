// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CHIP_GAP_SHARE, STAMP_LINE_SHARE, roomChipAt } from './room-chip'

const room = [
  [0.2, 0.2],
  [0.4, 0.2],
  [0.4, 0.5],
  [0.2, 0.5],
] as const

describe('roomChipAt', () => {
  it('sits just under the printed stamp, clear of its lines', () => {
    const [x, y] = roomChipAt(room, [0.3, 0.3], 2)

    expect(x).toBeCloseTo(0.3)
    expect(y).toBeCloseTo(0.3 + STAMP_LINE_SHARE + CHIP_GAP_SHARE)
  })

  it('stays inside a room whose stamp sits low', () => {
    const [, y] = roomChipAt(room, [0.3, 0.495], 3)

    expect(y).toBeCloseTo(0.5 - CHIP_GAP_SHARE)
  })
})
