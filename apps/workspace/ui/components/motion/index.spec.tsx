import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  motionBase,
  motionInstant,
  useIconSwapTransition,
  useMotionToken,
} from './index'

describe('useMotionToken', () => {
  const stubReducedMotion = (reduce: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: reduce && query.includes('reduce'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
        }) as unknown as MediaQueryList
    )

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hands back motionInstant, delay included, under reduced motion', () => {
    stubReducedMotion(true)
    const { result } = renderHook(() => useMotionToken({ ...motionBase, delay: 0.3 }))
    expect(result.current).toBe(motionInstant)
  })
})

describe('iconSwapTransition', () => {
  const stubReducedMotion = (reduce: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: reduce && query.includes('reduce'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList
    )

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('makes both halves instant under reduced motion', () => {
    stubReducedMotion(true)
    const { result } = renderHook(() => useIconSwapTransition())
    expect(result.current).toEqual({ enter: motionInstant, exit: motionInstant })
  })
})
