import { act, renderHook } from '@/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useInsideProgram } from './inside-program'

describe('useInsideProgram', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('notices the bridge the add-on hands over after the page has loaded', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useInsideProgram())
    expect(result.current).toBe(false)
    vi.stubGlobal('CadHost', {})
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe(true)
  })
})
