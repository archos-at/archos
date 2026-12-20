/**
 * @vitest-environment happy-dom
 *
 * The reasoning-skills preference: the pure reader's fail-open default, and the
 * hook's hydrate-then-persist cycle.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

const fetchUserPreferences = vi.fn()
const persist = vi.fn()

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>()
  return {
    ...actual,
    fetchUserPreferences: (...args: unknown[]) => fetchUserPreferences(...args),
    setShowReasoningSkills: (...args: unknown[]) => persist(...args),
  }
})
import { useShowReasoningSkills } from './use-show-reasoning-skills'

beforeEach(() => {
  fetchUserPreferences.mockReset()
  persist.mockReset()
  persist.mockResolvedValue(true)
})

describe('useShowReasoningSkills', () => {
  it('hydrates from the stored preference', async () => {
    fetchUserPreferences.mockResolvedValue({ showReasoningSkills: true })
    const { result } = renderHook(() => useShowReasoningSkills())

    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.showReasoningSkills).toBe(true)
  })
})
