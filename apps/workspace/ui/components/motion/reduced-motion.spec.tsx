import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { scrollTravel } from './reduced-motion'

const askFor = (reduced: boolean) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: reduced, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList
  )

describe('reduced motion', () => {
  afterEach(() => vi.restoreAllMocks())

  it('is known on the first render, before an entrance could start', () => {
    askFor(true)
    const seen: boolean[] = []
    const Probe = () => {
      seen.push(useReducedMotion())
      return null
    }
    render(<Probe />)
    expect(seen).not.toContain(false)
  })

  it.each([
    [true, 'auto'],
    [false, 'smooth'],
  ] as const)('decides whether a scroll travels (reduced: %s)', (reduced, behavior) => {
    askFor(reduced)
    expect(scrollTravel()).toBe(behavior)
  })
})
