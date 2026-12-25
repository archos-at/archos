import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => ({ enabledDataSourceIds: [], availableDataSources: [], setEnabledDataSources: vi.fn() }) },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))
vi.mock('@/adapters/api/conversations-client', () => ({
  conversationsClient: {
    list: vi.fn().mockResolvedValue([]),
    listReadableMessages: vi.fn().mockResolvedValue({ messages: [] }),
    newestFrameAge: vi.fn().mockResolvedValue(null),
  },
}))

const nav = vi.hoisted(() => ({ pathname: '/app/projects/p1/chat', search: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.search,
}))

import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { useSessionUrl } from './use-session-url'

const replacedUrl = vi.spyOn(window.history, 'replaceState')

const chat = (id: string, minutesAgo: number): Conversation => {
  const at = new Date(Date.now() - minutesAgo * 60_000)
  return {
    id,
    userId: 'u1',
    projectId: 'p1',
    title: id,
    messages: [{ id: `${id}-m`, role: 'user', content: 'Hallo', timestamp: at }],
    createdAt: at,
    updatedAt: at,
  }
}

const workedIn = chat('s_worked_in', 90)
const lookedNewer = chat('s_looked_newer', 20)

beforeEach(() => {
  replacedUrl.mockClear()
  nav.pathname = '/app/projects/p1/chat'
  nav.search = new URLSearchParams()
  useChatStore.setState({
    currentUserId: 'u1',
    projectId: 'p1',
    currentConversation: null,
    conversations: [workedIn, lookedNewer],
    lastChatBySide: {},
  })
})
afterEach(() => {
  useChatStore.setState({ currentConversation: null, conversations: [], projectId: null, currentUserId: null, lastChatBySide: {} })
})

describe('coming back to the chat opens the chat worked in last (#1544)', () => {
  test('after the page loads again, while sign-in first reads as nobody', () => {
    useChatStore.getState().selectConversation('s_worked_in')
    useChatStore.getState().setProjectId(null)
    useChatStore.getState().setCurrentUser(null)
    useChatStore.getState().setCurrentUser('u1')
    expect(useChatStore.getState().currentConversation).toBeNull()

    const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
    act(() => useChatStore.getState().enterSide('p1'))
    rerender()

    expect(useChatStore.getState().currentConversation?.id).toBe('s_worked_in')
    expect(String(replacedUrl.mock.calls.at(-1)?.[2])).toContain('session=s_worked_in')
  })

  test('the address counts as settled only once the chat it means is open', () => {
    const { result, rerender } = renderHook(({ isAuthenticated }) => useSessionUrl({ isAuthenticated }), {
      initialProps: { isAuthenticated: false },
    })
    expect(result.current.addressSettled).toBe(false)
    rerender({ isAuthenticated: true })
    expect(result.current.addressSettled).toBe(true)
    expect(useChatStore.getState().currentConversation).not.toBeNull()
  })

  test('a chat opened on the side is remembered for it at once, not only once the side is left', () => {
    useChatStore.getState().selectConversation('s_worked_in')

    expect(useChatStore.getState().lastChatBySide).toEqual({ p1: 's_worked_in' })
  })
})
