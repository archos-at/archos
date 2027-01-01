import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_DONE_NOTE_MS, useAnswerJustDone } from './use-answer-just-done'

describe('the moment an answer is done', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const watch = (live: boolean) =>
    renderHook(({ turnLive, hasAnswer, chat }) => useAnswerJustDone(turnLive, hasAnswer, chat), {
      initialProps: { turnLive: live, hasAnswer: true, chat: 'a' },
    })

  it('lasts a moment after the end, and is not there for an answer that was done before', () => {
    const { result, rerender } = watch(false)
    expect(result.current).toBe(false)
    rerender({ turnLive: true, hasAnswer: true, chat: 'a' })
    rerender({ turnLive: false, hasAnswer: true, chat: 'a' })
    expect(result.current).toBe(true)
    act(() => void vi.advanceTimersByTime(ANSWER_DONE_NOTE_MS))
    expect(result.current).toBe(false)
  })

  it('does not come from leaving a chat whose answer runs, nor from a turn without an answer', () => {
    const { result, rerender } = watch(true)
    rerender({ turnLive: false, hasAnswer: true, chat: 'b' })
    expect(result.current).toBe(false)
    rerender({ turnLive: true, hasAnswer: false, chat: 'b' })
    rerender({ turnLive: false, hasAnswer: false, chat: 'b' })
    expect(result.current).toBe(false)
  })
})
