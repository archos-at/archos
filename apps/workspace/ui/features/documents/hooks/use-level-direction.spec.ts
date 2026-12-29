import { describe, expect, it } from 'vitest'
import { renderHook } from '@/test-utils'
import { useLevelDirection } from './use-level-direction'

describe('useLevelDirection', () => {
  it('points the way of the last level change, and nowhere once the same level is drawn another way', () => {
    const { result, rerender } = renderHook(({ depth, listing }) => useLevelDirection(depth, listing), {
      initialProps: { depth: 0, listing: 'cards' },
    })
    expect(result.current).toBe(0)
    rerender({ depth: 1, listing: 'cards' })
    expect(result.current).toBe(1)
    rerender({ depth: 1, listing: 'cards' })
    expect(result.current).toBe(1)
    rerender({ depth: 1, listing: 'list' })
    expect(result.current).toBe(0)
    rerender({ depth: 0, listing: 'list' })
    expect(result.current).toBe(-1)
  })
})
