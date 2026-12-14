import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useBriefCollapsed } from './use-brief-collapsed'

describe('useBriefCollapsed', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => window.localStorage.clear())

  it('is folded by default', () => {
    const { result } = renderHook(() => useBriefCollapsed())
    expect(result.current[0]).toBe(true)
  })
})
