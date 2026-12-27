import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@/test-utils'
import { measurement, room, square } from './plan-rooms.fixtures'
import { movedMeasurement, moveOf, useMovingArea, useRoomMoves } from './room-moves'

const WIDER: [number, number][] = [
  [0.05, 0.1],
  [0.4, 0.1],
  [0.4, 0.4],
  [0.1, 0.4],
]

describe('a room while one of its corners moves', () => {
  it('scales the measured area and its interval by how much the outline grew', () => {
    const kitchen = room({ points: square(0.1, 0.1, 0.3), measurement: measurement(24, { low: 23, high: 25 }) })
    const moved = movedMeasurement(kitchen, WIDER)
    expect(moved?.value).toBeCloseTo(26, 6)
    expect(moved?.low).toBeCloseTo((23 * 26) / 24, 6)
    expect(moved?.high).toBeCloseTo((25 * 26) / 24, 6)
    expect(moveOf(kitchen, WIDER)).toEqual({ room: kitchen.id, area: moved?.value })
  })

  it('keeps a room without an area as it is', () => {
    const open = room({ measurement: null })
    expect(movedMeasurement(open, WIDER)).toBeNull()
    expect(moveOf(open, WIDER)).toBeNull()
  })

  it('tells only the moving room’s card, and nothing once the corner is let go', () => {
    const { result } = renderHook(() => {
      const moves = useRoomMoves()
      return { moves, kitchen: useMovingArea(moves, 'room-1'), living: useMovingArea(moves, 'room-2') }
    })
    act(() => result.current.moves.hold({ room: 'room-1', area: 26 }))
    expect(result.current.kitchen).toBe(26)
    expect(result.current.living).toBeNull()

    act(() => result.current.moves.hold(null))
    expect(result.current.kitchen).toBeNull()
  })
})
