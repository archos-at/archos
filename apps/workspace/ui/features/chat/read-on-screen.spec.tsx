import { act, renderHook } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { markConversationMinted } from './conversation-on-server'
import { useChatStore } from './store'
import type { ChatMessage, Conversation } from './types'
import { useReadOnScreen } from './read-on-screen'

const client = vi.hoisted(() => ({ markRead: vi.fn() }))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))

const message = (id: string, messageType: ChatMessage['messageType']): ChatMessage => ({
  id,
  role: messageType === 'user' ? 'user' : 'assistant',
  content: id,
  timestamp: new Date(),
  messageType,
})
const chat = (id: string, messages: ChatMessage[]): Conversation => ({
  id,
  userId: 'u1',
  projectId: null,
  title: id,
  messages,
  attention: { messageId: 'a', saidAt: new Date(), waits: false, unread: 'answered' },
  createdAt: new Date(),
  updatedAt: new Date(),
})
const open = (conversation: Conversation) =>
  useChatStore.setState({ conversations: [conversation], currentConversation: conversation, unseenAnswers: { [conversation.id]: 'answered' }, isStreaming: false, chatOnScreen: null })
const lookAway = (away: boolean) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(away ? 'hidden' : 'visible')
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}
const settled = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve))))

beforeEach(() => {
  vi.restoreAllMocks()
  client.markRead.mockReset().mockResolvedValue(undefined)
})

describe('a chat is read while the person can see it', () => {
  test('opening it takes its mark away, here and in the list, and tells the server how far it was read, once', async () => {
    open(chat('seen', [message('q', 'user'), message('a', 'agent_response')]))
    const { rerender } = renderHook(() => useReadOnScreen(false))
    rerender()
    await settled()

    expect(useChatStore.getState()).toMatchObject({ chatOnScreen: 'seen', unseenAnswers: {} })
    expect(useChatStore.getState().conversations[0]!.attention?.unread).toBeNull()
    expect(client.markRead.mock.calls).toEqual([['seen', 'a']])
  })

  test('in another tab it is not on the screen, and coming back is reading it', async () => {
    open(chat('away', [message('q', 'user'), message('a', 'agent_response')]))
    lookAway(true)
    renderHook(() => useReadOnScreen(false))
    await settled()
    expect(useChatStore.getState().chatOnScreen).toBeNull()
    expect(client.markRead).not.toHaveBeenCalled()

    lookAway(false)
    await settled()
    expect(useChatStore.getState().chatOnScreen).toBe('away')
    expect(client.markRead.mock.calls).toEqual([['away', 'a']])
  })

  test('leaving the page takes it off the screen', () => {
    open(chat('left', [message('a', 'agent_response')]))
    const { unmount } = renderHook(() => useReadOnScreen(false))
    unmount()
    expect(useChatStore.getState().chatOnScreen).toBeNull()
  })

  test('no mark while the answer is written, for the person’s own words, for a shared chat, or for one the server does not hold', async () => {
    const heard = [message('q', 'user'), message('a', 'agent_response')]
    open(chat('writing', heard))
    useChatStore.setState({ isStreaming: true })
    renderHook(() => useReadOnScreen(false)).unmount()
    open(chat('asked', heard.slice(0, 1)))
    renderHook(() => useReadOnScreen(false)).unmount()
    open(chat('shared', heard))
    renderHook(() => useReadOnScreen(true)).unmount()
    markConversationMinted('only-here')
    open(chat('only-here', heard))
    renderHook(() => useReadOnScreen(false)).unmount()
    await settled()
    expect(client.markRead).not.toHaveBeenCalled()
  })

  test('a mark the server did not take is sent again the next time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    client.markRead.mockRejectedValueOnce(new Error('offline'))
    open(chat('again', [message('a', 'agent_response')]))
    renderHook(() => useReadOnScreen(false)).unmount()
    await settled()
    renderHook(() => useReadOnScreen(false)).unmount()
    await settled()
    expect(client.markRead).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledOnce()
  })
})
