import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => ({ enabledDataSourceIds: [], availableDataSources: [], setEnabledDataSources: vi.fn() }) },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))

const nav = vi.hoisted(() => ({ pathname: '/app/projects/p1/chat', search: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.search,
}))

const client = vi.hoisted(() => ({
  list: vi.fn(),
  listReadableMessages: vi.fn(),
  newestFrameAge: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))

import { useChatStore } from '@/features/chat/store'
import { forgetSideLoads } from '@/features/chat/stores/session-server-sync'
import type { Conversation } from '@/features/chat/types'
import { useSessionUrl } from './use-session-url'

const replacedUrl = vi.spyOn(window.history, 'replaceState')

const planC: Conversation = {
  id: 's_plan_c',
  userId: 'u1',
  projectId: 'p1',
  title: 'Grundriss C',
  messages: [],
  createdAt: new Date(500),
  updatedAt: new Date(500),
}

const listed = (id: string) => ({ id, title: id, projectId: 'p1', createdBy: 'u1', createdAt: new Date(900).toISOString(), updatedAt: new Date(900).toISOString() })

function later<T>() {
  let answer: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => {
    answer = resolve
  })
  return { promise, answer }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000)
  forgetSideLoads()
  replacedUrl.mockClear()
  client.list.mockReset()
  client.listReadableMessages.mockReset()
  nav.search = new URLSearchParams()
})
afterEach(() => {
  vi.useRealTimers()
  useChatStore.setState({ currentConversation: null, conversations: [], projectId: null, currentUserId: null, serverSides: {}, linkAsks: {}, lastChatBySide: {} })
})

describe('asking from a document with no conversation yet (QA on 288bbd03, four times from four documents)', () => {
  test('the new conversation wins: the URL and the open chat stay on it while the remembered one and an older listing answer late', async () => {
    const staleListing = later<unknown[]>()
    const rememberedMessages = later<{ messages: unknown[] }>()
    client.list.mockImplementationOnce(() => staleListing.promise).mockResolvedValue([listed('s_plan_c'), listed('s_new')])
    client.listReadableMessages.mockImplementation((id: string) =>
      id === 's_plan_c' ? rememberedMessages.promise : Promise.resolve({ messages: [] })
    )
    useChatStore.setState({
      currentUserId: 'u1',
      projectId: null,
      currentConversation: null,
      conversations: [planC],
      lastChatBySide: { p1: 's_plan_c' },
      serverConversationsLoaded: true,
      serverSides: { 'project:p1': { ids: ['s_plan_c'], since: 0 } },
      linkAsks: {},
    })
    const warmUp = useChatStore.getState().loadServerConversations('p1', 'project')
    await vi.waitFor(() => expect(client.list).toHaveBeenCalledTimes(1))

    vi.setSystemTime(1_095)
    nav.search = new URLSearchParams('session=s_new')
    const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
    let linkAnswered: Promise<void> = Promise.resolve()
    act(() => {
      useChatStore.getState().enterSide('p1', 's_new')
      linkAnswered = useChatStore.getState().loadServerConversations('p1', 'project', 's_new')
    })
    rerender()

    vi.setSystemTime(1_399)
    await act(async () => {
      staleListing.answer([listed('s_plan_c')])
      await warmUp
    })
    rerender()
    await act(async () => {
      await linkAnswered
    })
    rerender()
    await act(async () => {
      rememberedMessages.answer({ messages: [] })
      await rememberedMessages.promise
    })
    rerender()

    expect(useChatStore.getState().currentConversation?.id).toBe('s_new')
    for (const [, , url] of replacedUrl.mock.calls) expect(String(url)).toContain('session=s_new')
    expect(replacedUrl.mock.calls.flat().join(' ')).not.toContain('s_plan_c')
  })
})
