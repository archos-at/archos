import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useAnsweredChoice } from './results-status'

describe('useAnsweredChoice', () => {
  it('counts a new choice only once its answer is there, so the old results do not fade in again', () => {
    const first = { total: 2 }
    const second = { total: 1 }
    const { result, rerender } = renderHook(({ answer, choice }) => useAnsweredChoice(answer, choice), {
      initialProps: { answer: first, choice: '' },
    })

    rerender({ answer: first, choice: 'document' })
    expect(result.current).toBe('')

    rerender({ answer: second, choice: 'document' })
    expect(result.current).toBe('document')
  })
})
