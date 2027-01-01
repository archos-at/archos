import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useArrivesOnChange } from './use-arrives-on-change'

describe('useArrivesOnChange', () => {
  it('leaves what is there first still, and fades in what takes its place', () => {
    const { result, rerender } = renderHook(({ step }) => useArrivesOnChange(step), { initialProps: { step: 'filing' } })
    expect(result.current).toBeUndefined()

    rerender({ step: 'reading' })
    expect(result.current).toContain('animate-arrive')

    rerender({ step: 'filing' })
    expect(result.current).toContain('animate-arrive')
  })
})
