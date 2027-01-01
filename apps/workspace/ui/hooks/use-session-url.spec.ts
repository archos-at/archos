import { describe, test, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { noteNavigationStart } from '@/shared/utils/settle-address'
import { useSessionUrl } from './use-session-url'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '@/features/chat/store'
import type { ChatMessage, Conversation } from '@/features/chat/types'

const mockRouter = {
  replace: vi.fn(),
  push: vi.fn(),
}

const replacedUrl = vi.spyOn(window.history, 'replaceState')
const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))

const mockPathname = '/'
let mockSearchParams = new URLSearchParams()

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}))

const conversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  id: 'c-1',
  userId: 'user-1',
  title: 'Rettungswege',
  messages: [],
  createdAt: new Date('2026-07-29T08:00:00Z'),
  updatedAt: new Date('2026-07-29T08:00:00Z'),
  ...overrides,
})

const message = (): ChatMessage => ({
  id: 'm-1',
  role: 'user',
  content: 'Wie breit muss der Fluchtweg sein?',
  timestamp: new Date('2026-07-29T08:00:00Z'),
})

const mockChatStore = {
  currentConversation: null as Conversation | null,
  currentUserId: null as string | null,
  conversations: [] as Conversation[],
  lastChatBySide: {} as Record<string, string>,
  serverConversationsLoaded: true as boolean,
  selectConversation: vi.fn((id: string) => {
    mockChatStore.currentConversation = mockChatStore.getUserConversations().find((c) => c.id === id) ?? null
  }),
  getUserConversations: vi.fn((): Conversation[] => []),
} satisfies DeepPartial<ChatStoreWithHydration>

vi.mock('@/features/chat/store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) =>
    selector ? selector(asStoreState<ChatStoreWithHydration>(mockChatStore)) : mockChatStore
  ),
}))

describe('useSessionUrl', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSearchParams = new URLSearchParams()
    mockChatStore.currentConversation = null
    mockChatStore.currentUserId = null
    mockChatStore.conversations = []
    mockChatStore.serverConversationsLoaded = true
    mockChatStore.getUserConversations.mockReturnValue([])
  })

  test('writes the session into the URL without a server render, so the route skeleton never covers a chat that just began', () => {
    mockChatStore.currentUserId = 'user-1'
    mockChatStore.currentConversation = conversation({ id: 'just-created', messages: [message()] })
    mockChatStore.getUserConversations.mockReturnValue([mockChatStore.currentConversation])

    renderHook(() => useSessionUrl({ isAuthenticated: true }))

    expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?session=just-created')
    expect(mockRouter.replace).not.toHaveBeenCalled()
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  test('leaves the URL alone while a tap already leads to another page, which writing it would undo', () => {
    mockChatStore.currentUserId = 'user-1'
    mockChatStore.currentConversation = conversation({ id: 'just-created', messages: [message()] })
    mockChatStore.getUserConversations.mockReturnValue([mockChatStore.currentConversation])
    noteNavigationStart('/app/projects/p1/files', 'push')

    renderHook(() => useSessionUrl({ isAuthenticated: true }))

    expect(replacedUrl).not.toHaveBeenCalled()
    noteNavigationStart('/', 'replace')
  })

  describe('updateSessionUrl', () => {
    test('preserves other query parameters', () => {
      mockSearchParams = new URLSearchParams('other=param')

      const { result } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      act(() => {
        result.current.updateSessionUrl('session-123')
      })

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?other=param&session=session-123')
    })
  })

  describe('initial URL sync', () => {
    test('a bare chat link reopens the person\'s own chat, not a newer one the agent started', () => {
      mockChatStore.currentUserId = 'user-1'
      const own = conversation({ id: 'own', messages: [message()], updatedAt: new Date(Date.now() - 600_000) })
      const agents = conversation({ id: 'agents', startedByAgent: true, updatedAt: new Date() })
      mockChatStore.conversations = [agents, own]
      mockChatStore.getUserConversations.mockReturnValue([agents, own])

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('own')
    })

    test('selects conversation when session exists in URL', async () => {
      mockSearchParams = new URLSearchParams('session=session-123')
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 'session-123', title: 'Test Session' }),
      ])

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('session-123')
    })

    test('a deep link keeps its session while its chat is being opened', () => {
      mockSearchParams = new URLSearchParams('session=session-123')
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.getUserConversations.mockReturnValue([conversation({ id: 'session-123' })])

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('session-123')
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('a chat the lists hide, a run’s own, settles the address once the page has opened it, so its composer sends', () => {
      const runChat = conversation({ id: 'run-chat', jobId: 'task-1' })
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.conversations = [runChat]
      mockChatStore.serverConversationsLoaded = false
      mockSearchParams = new URLSearchParams('session=run-chat')

      const { result, rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
      expect(result.current.addressSettled).toBe(false)

      mockChatStore.currentConversation = runChat
      rerender()

      expect(result.current.addressSettled).toBe(true)
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('clears invalid session from URL', async () => {
      mockSearchParams = new URLSearchParams('session=invalid-session')
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 'session-123', title: 'Test Session' }),
      ])

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/')
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Chat|chat/), { id: 'chat-link-gone' })
    })

    test('holds an unknown session id until the server list has been fetched', () => {
      mockSearchParams = new URLSearchParams('session=s_shared_1')
      mockChatStore.currentUserId = 'user-anna'
      mockChatStore.serverConversationsLoaded = false
      mockChatStore.getUserConversations.mockReturnValue([])

      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(replacedUrl).not.toHaveBeenCalled()
      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
      expect(toastError).not.toHaveBeenCalled()

      mockChatStore.conversations = [conversation({ id: 's_shared_1' })]
      mockChatStore.serverConversationsLoaded = true
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 's_shared_1', title: 'Brandschutz Halle 3' }),
      ])
      rerender()

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('s_shared_1')
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('still clears a genuinely stale id once the server has answered', () => {
      mockSearchParams = new URLSearchParams('session=s_deleted')
      mockChatStore.currentUserId = 'user-anna'
      mockChatStore.serverConversationsLoaded = false

      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
      expect(replacedUrl).not.toHaveBeenCalled()

      mockChatStore.serverConversationsLoaded = true
      mockChatStore.conversations = [conversation({ id: 'other' })]
      rerender()

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/')
    })

    test('does not call a chat missing that the reader had open and then deleted', () => {
      mockSearchParams = new URLSearchParams('session=s_mine')
      mockChatStore.currentUserId = 'user-anna'
      mockChatStore.getUserConversations.mockReturnValue([conversation({ id: 's_mine' })])
      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      mockChatStore.currentConversation = null
      mockChatStore.getUserConversations.mockReturnValue([])
      rerender()

      expect(toastError).not.toHaveBeenCalled()
    })

    test('does nothing when not authenticated', async () => {
      mockSearchParams = new URLSearchParams('session=session-123')
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 'session-123', title: 'Test Session' }),
      ])

      renderHook(() => useSessionUrl({ isAuthenticated: false }))

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
    })

    test('does nothing when no currentUserId', async () => {
      mockSearchParams = new URLSearchParams('session=session-123')
      mockChatStore.currentUserId = null
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 'session-123', title: 'Test Session' }),
      ])

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
    })
  })

  describe('resuming the last session when the URL carries none', () => {
    const conv = (over: Partial<Conversation> = {}): Conversation =>
      conversation({ userId: 'u-1', updatedAt: new Date(Date.now() - 60_000), messages: [message()], ...over })

    test('opens the most recent session and puts it back in the URL', () => {
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.conversations = [conv({ id: 'recent' })]

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('recent')
      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?session=recent')
    })

    test('a bare chat link reopens the chat open on this side, not the newest one (the phone’s Chat tab)', () => {
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.currentConversation = conv({ id: 'left', userId: 'u-1', updatedAt: new Date(Date.now() - 3 * 60 * 60 * 1000) })
      mockChatStore.conversations = [conv({ id: 'newer', userId: 'u-1' }), mockChatStore.currentConversation]

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).toHaveBeenCalledWith('left')
      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?session=left')
    })

    test('never reopens a chat of another side or another person', () => {
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.currentConversation = conv({ id: 'theirs', userId: 'u-2' })
      renderHook(() => useSessionUrl({ isAuthenticated: true }))
      expect(mockChatStore.selectConversation).not.toHaveBeenCalledWith('theirs')

      vi.clearAllMocks()
      mockChatStore.currentConversation = conv({ id: 'project-chat', userId: 'u-1', projectId: 'p1' })
      renderHook(() => useSessionUrl({ isAuthenticated: true }))
      expect(mockChatStore.selectConversation).not.toHaveBeenCalledWith('project-chat')
    })

    test('leaves a stale session alone — a new day starts fresh', () => {
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.conversations = [conv({ id: 'stale', updatedAt: new Date(Date.now() - 36 * 60 * 60 * 1000) })]

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('does not resume for a signed-out visitor', () => {
      mockChatStore.currentUserId = null
      mockChatStore.conversations = [conv({ id: 'recent' })]

      renderHook(() => useSessionUrl({ isAuthenticated: false }))

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
    })
  })

  describe('„Neuer Chat“ (?new=1) wins over resuming the last chat', () => {
    const recent = (): Conversation =>
      conversation({ id: 'recent', userId: 'u-1', updatedAt: new Date(Date.now() - 60_000), messages: [message()] })

    test('arriving with ?new=1 neither resumes the last chat nor writes the URL', () => {
      mockSearchParams = new URLSearchParams('new=1')
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.conversations = [recent()]

      renderHook(() => useSessionUrl({ isAuthenticated: true }))

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('once the new-chat flow drops ?new=1, the empty draft stays and the old chat is not reopened', () => {
      mockSearchParams = new URLSearchParams('new=1')
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.conversations = [recent()]
      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      mockSearchParams = new URLSearchParams()
      rerender()

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('„Neuer Chat“ while the linked chat is still asked for ends the wait, and the newest chat never covers the draft', () => {
      mockSearchParams = new URLSearchParams('session=s_linked')
      mockChatStore.currentUserId = 'u-1'
      mockChatStore.serverConversationsLoaded = false
      mockChatStore.conversations = [recent()]
      const { result, rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()

      act(() => result.current.clearSessionUrl())
      mockSearchParams = new URLSearchParams()
      rerender()
      mockChatStore.serverConversationsLoaded = true
      rerender()

      expect(mockChatStore.selectConversation).not.toHaveBeenCalled()
      expect(replacedUrl.mock.calls.map(([, , url]) => url)).toEqual(['/'])
    })

    test('never writes ?new=1 back next to a session, so the next „Neuer Chat“ link is a real change', () => {
      mockSearchParams = new URLSearchParams('new=1&tab=files')
      const { result } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      act(() => result.current.updateSessionUrl('s-1'))

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?tab=files&session=s-1')
    })
  })

  describe('URL sync on conversation change', () => {
    test('updates URL when current conversation changes', async () => {
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.currentConversation = conversation({ id: 'session-123' })

      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      rerender()

      mockChatStore.currentConversation = conversation({ id: 'session-456' })
      rerender()

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/?session=session-456')
    })

    test('Back to another chat leaves the URL to the page, which opens that chat (the #185 loop)', () => {
      const a = conversation({ id: 'chat-a' })
      const b = conversation({ id: 'chat-b' })
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.getUserConversations.mockReturnValue([a, b])
      mockSearchParams = new URLSearchParams('session=chat-b')
      mockChatStore.currentConversation = b

      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))
      rerender()
      replacedUrl.mockClear()

      mockSearchParams = new URLSearchParams('session=chat-a')
      rerender()
      expect(replacedUrl).not.toHaveBeenCalled()

      mockChatStore.currentConversation = a
      rerender()
      expect(replacedUrl).not.toHaveBeenCalled()
    })

    test('clears URL when conversation is cleared', async () => {
      mockSearchParams = new URLSearchParams('session=session-123')
      mockChatStore.currentUserId = 'user-1'
      mockChatStore.currentConversation = conversation({ id: 'session-123' })
      mockChatStore.getUserConversations.mockReturnValue([
        conversation({ id: 'session-123', title: 'Test Session' }),
      ])

      const { rerender } = renderHook(() => useSessionUrl({ isAuthenticated: true }))

      rerender()

      mockChatStore.currentConversation = null
      rerender()

      expect(replacedUrl).toHaveBeenCalledWith(null, '', '/')
    })
  })
})
