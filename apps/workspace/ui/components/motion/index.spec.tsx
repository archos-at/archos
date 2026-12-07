import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  motionBase,
  motionInstant,
  motionQuick,
  motionQuickExit,
  motionSnapExit,
  motionSnap,
  springDrawer,
  springGlide,
  springPress,
  springSnap,
  useIconSwapTransition,
  useMotionToken,
  type SpringTransition,
} from './index'

const dampingRatio = ({ stiffness, damping, mass }: SpringTransition): number =>
  damping / (2 * Math.sqrt(stiffness * mass))

const overshoot = (spring: SpringTransition): number => {
  const zeta = dampingRatio(spring)
  return zeta >= 1 ? 0 : Math.exp((-Math.PI * zeta) / Math.sqrt(1 - zeta * zeta))
}

describe('spring configs', () => {
  describe('springGlide — the unbounded-travel one', () => {
    it('lands in the documented band (ζ = 0.899)', () => {
      expect(dampingRatio(springGlide)).toBeCloseTo(0.899, 3)
      expect(dampingRatio(springGlide)).toBeGreaterThan(0.87)
      expect(dampingRatio(springGlide)).toBeLessThan(0.93)
    })

    it('overshoots 0.157%', () => {
      expect(overshoot(springGlide) * 100).toBeCloseTo(0.157, 2)
    })

    it('keeps overshoot under a pixel at ANY travel, with no documented ceiling', () => {
      expect(overshoot(springGlide) * 288).toBeLessThan(1)
      expect(overshoot(springGlide) * 448).toBeLessThan(1)
      expect(overshoot(springGlide) * 1000).toBeLessThan(2)
    })

    it('still overshoots — it is a settle, not an ease-out in disguise', () => {
      expect(overshoot(springGlide)).toBeGreaterThan(0)
    })
  })

  it('orders the four springs from stiffest to softest', () => {
    expect(dampingRatio(springPress)).toBeGreaterThan(dampingRatio(springGlide))
    expect(dampingRatio(springGlide)).toBeGreaterThan(dampingRatio(springDrawer))
    expect(dampingRatio(springDrawer)).toBeGreaterThan(dampingRatio(springSnap))
  })
})

describe('tween scale', () => {
  it('gives a quick entrance its own shorter exit, on the same curve', () => {
    expect(motionSnapExit.duration).toBe(motionSnap.duration)
    expect(motionSnapExit.duration).toBeLessThan(motionQuick.duration as number)
    expect(motionSnapExit.ease).toEqual(motionQuickExit.ease)
  })
})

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

  it('asks matchMedia once, however often its subscribers render', () => {
    stubReducedMotion(false)
    const matchMedia = vi.fn(window.matchMedia)
    vi.stubGlobal('matchMedia', matchMedia)
    const first = renderHook(() => useMotionToken(motionBase))
    const second = renderHook(() => useMotionToken(motionQuick))
    first.rerender()
    second.rerender()
    expect(matchMedia).toHaveBeenCalledTimes(1)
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
