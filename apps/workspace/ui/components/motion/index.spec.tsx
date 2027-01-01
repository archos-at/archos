import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  motionBase,
  motionInstant,
  springGlide,
  springGlideOnCompositor,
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

it('the glide of the compositor follows the spring it stands for', () => {
  const { stiffness, damping, mass } = springGlide
  const pace = Math.sqrt(stiffness / mass)
  const ratio = damping / (2 * Math.sqrt(stiffness * mass))
  const swing = pace * Math.sqrt(1 - ratio ** 2)
  const at = (seconds: number) =>
    1 - Math.exp(-ratio * pace * seconds) * (Math.cos(swing * seconds) + ((ratio * pace) / swing) * Math.sin(swing * seconds))
  const points = String(springGlideOnCompositor.easing).slice('linear('.length, -1).split(',').map(Number)
  const seconds = Number(springGlideOnCompositor.duration) / 1000
  points.forEach((point, index) => expect(point).toBeCloseTo(at((seconds * index) / (points.length - 1)), 2))
})
