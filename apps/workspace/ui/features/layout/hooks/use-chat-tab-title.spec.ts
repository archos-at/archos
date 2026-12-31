import { act, renderHook, waitFor } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { useChatTabTitle } from './use-chat-tab-title'

const chat = (over: Partial<Conversation> = {}): Conversation => ({
  id: 'c1', userId: 'me', title: 'Fluchtweg im Hof', messages: [], createdAt: new Date(0), updatedAt: new Date(0), ...over,
})
const look = (state: 'visible' | 'hidden'): void => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useChatTabTitle', () => {
  beforeEach(() => {
    document.title = 'Lindengasse · Chat'
    useChatStore.setState({ currentConversation: chat(), turns: {}, unseenAnswers: {}, chatOnScreen: null })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('names the open chat in front of the page, and gives the page its title back', () => {
    const { unmount } = renderHook(() => useChatTabTitle())
    expect(document.title).toBe('Fluchtweg im Hof · Lindengasse · Chat')
    unmount()
    expect(document.title).toBe('Lindengasse · Chat')
  })

  it('stays in front when the page writes its title anew', async () => {
    renderHook(() => useChatTabTitle())
    document.title = 'Seestadt · Chat'
    await waitFor(() => expect(document.title).toBe('Fluchtweg im Hof · Seestadt · Chat'))
  })

  it('names no temporary and no locked chat', () => {
    useChatStore.setState({ currentConversation: chat({ temporary: true }) })
    renderHook(() => useChatTabTitle())
    expect(document.title).toBe('Lindengasse · Chat')
    act(() => useChatStore.setState({ currentConversation: chat({ contentLocked: true }) }))
    expect(document.title).toBe('Lindengasse · Chat')
  })

  it('says an answer is ready only while the person is in another tab', () => {
    renderHook(() => useChatTabTitle())
    act(() => {
      look('hidden')
      useChatStore.setState({ unseenAnswers: { c1: 'answered' } })
    })
    expect(document.title).toBe('Answer ready: Fluchtweg im Hof · Lindengasse · Chat')
    act(() => look('visible'))
    expect(document.title).toBe('Fluchtweg im Hof · Lindengasse · Chat')
  })
})
