import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@/features/chat/types'
import { useAnsweredQuestion } from './use-answered-question'
import { useThreadScrollState } from './use-thread-scroll'

const message = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role: 'assistant',
  messageType: 'agent_response',
  content: id,
  timestamp: new Date(0),
  ...over,
})
const asked = message('q', { role: 'user', messageType: 'user' })
const open = message('p', { messageType: 'prompt' })
const answered = { ...open, isPromptResponded: true }

function follow(first: { messages: ChatMessage[]; running?: boolean; conversationId?: string }) {
  const scrollToLatest = vi.fn()
  const hook = renderHook(
    ({ messages, running = false, conversationId = 'c' }: typeof first) => {
      const scroll = useThreadScrollState()
      const answerId = useAnsweredQuestion(scroll, { conversationId, messages, ownTurnRunning: running, scrollToLatest })
      return { scroll, answerId }
    },
    { initialProps: first }
  )
  return { ...hook, scrollToLatest }
}

describe("answering the agent's question", () => {
  it('goes to the end at once, and puts the answer at the top when it comes', () => {
    const { result, rerender, scrollToLatest } = follow({ messages: [asked, open] })
    expect(scrollToLatest).not.toHaveBeenCalled()
    rerender({ messages: [asked, answered], running: true })
    expect(scrollToLatest).toHaveBeenCalledTimes(1)
    expect(result.current.answerId).toBeNull()
    rerender({ messages: [asked, answered, message('a')], running: true })
    expect(result.current.answerId).toBe('a')
    expect(scrollToLatest).toHaveBeenCalledTimes(1)
  })

  it('leaves a reader where they are who scrolled up meanwhile', () => {
    const { result, rerender } = follow({ messages: [asked, open] })
    rerender({ messages: [asked, answered], running: true })
    act(() => {
      result.current.scroll.followRef.current = false
    })
    rerender({ messages: [asked, answered, message('a')], running: true })
    expect(result.current.answerId).toBeNull()
  })

  it('moves nothing for a question answered before, elsewhere, or in another thread', () => {
    const before = follow({ messages: [asked, answered], running: true })
    before.rerender({ messages: [asked, answered, message('a')], running: true })
    expect(before.scrollToLatest).not.toHaveBeenCalled()

    const elsewhere = follow({ messages: [asked, open] })
    elsewhere.rerender({ messages: [asked, answered, message('a')], running: false })
    expect(elsewhere.scrollToLatest).not.toHaveBeenCalled()

    const other = follow({ messages: [asked, open] })
    other.rerender({ messages: [asked, answered], running: true, conversationId: 'd' })
    expect(other.scrollToLatest).not.toHaveBeenCalled()
  })
})
