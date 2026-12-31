import { act, cleanup, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { RAIL_CHAT_LIMIT, useRailChats } from '@/components/shell/rail-chats'
import { useRailSide, type RailSide } from '@/components/shell/rail-side'
import { recordRecentProject } from '@/components/shell/recent-projects'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { useLayoutStore } from '../store'
import type { ConversationActivity } from '@/lib/turns/conversation-activity'
import type { CollaborationEvent } from '@/lib/events/types'
import { RailChatsProvider } from './rail-chats-provider'

const replace = vi.fn()
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('next/navigation', () => ({ usePathname: () => '', useRouter: () => ({ replace }) }))

let live: { onEvent?: (event: CollaborationEvent) => void; onRefresh?: () => void } = {}
vi.mock('@/features/collaboration/live-events', () => ({
  useLiveEvents: (options: typeof live) => {
    live = options
    return { connected: true }
  },
}))

const day = (n: number): Date => new Date(2026, 10, n)

const conversation = (id: string, updatedAt: Date, over: Partial<Conversation> = {}): Conversation => ({
  id,
  userId: 'u1',
  projectId: 'p1',
  title: `Chat ${id}`,
  messages: [],
  createdAt: updatedAt,
  updatedAt,
  ...over,
})

let captured: ReturnType<typeof useRailChats> = null
function Probe(): null {
  captured = useRailChats()
  return null
}

const confirmEverySide = (): void => {
  const ids = useChatStore.getState().conversations.map((c) => c.id)
  const listing = { ids, since: Number.MAX_SAFE_INTEGER }
  useChatStore.setState({ serverSides: { 'personal:': listing, 'project:p1': listing, 'project:p2': listing } })
}

const show = (pathname: string, { confirmed = true, lastSide }: { confirmed?: boolean; lastSide?: RailSide } = {}) => {
  if (confirmed) confirmEverySide()
  cleanup()
  return render(
    <RailChatsProvider projectIds={['p1', 'p2']} lastSide={lastSide} pathname={pathname}>
      <Probe />
    </RailChatsProvider>
  )
}

describe('RailChatsProvider in a fresh browser', () => {
  beforeEach(() => {
    captured = null
    useChatStore.setState({ currentUserId: null, projectId: null, conversations: [conversation('c1', day(1))], loadServerConversations: vi.fn(async () => {}) })
  })

  test('lists the chats on a page that has no chat on it', () => {
    show('/app/projects/p1/files')
    expect(captured?.items.map((chat) => chat.id)).toEqual(['c1'])
  })
})

describe('RailChatsProvider', () => {
  const selectConversation = vi.fn()
  const loadServerConversations = vi.fn(async () => {})

  beforeEach(() => {
    captured = null
    selectConversation.mockReset()
    loadServerConversations.mockClear()
    const mine = [1, 2, 3, 4, 5, 6, 7].map((n) => conversation(`c${n}`, day(n)))
    useChatStore.setState({
      currentUserId: 'u1',
      projectId: 'p2',
      conversations: [
        ...mine,
        conversation('other-project', day(9), { projectId: 'p2' }),
        conversation('colleague', day(9), { userId: 'u2' }),
        conversation('untitled', day(8), { title: '', messages: [{ id: 'u1', role: 'user', content: 'Frage', timestamp: day(8) } as never] }),
      ],
      currentConversation: mine[5]!,
      selectConversation,
      loadServerConversations,
    })
    useLayoutStore.setState({ isSessionsPanelOpen: false })
  })

  test('Projekt lists only this project’s chats of the reader, newest first, each opening in it (ADR-0193)', () => {
    useChatStore.setState({
      conversations: [...useChatStore.getState().conversations, conversation('alone', day(10), { projectId: null })],
    })
    show('/app/projects/p1/files')
    expect(captured?.items.map((item) => item.id)).toEqual(['untitled', 'c7', 'c6', 'c5', 'c4'])
    expect(captured?.items.find((item) => item.id === 'untitled')?.title).toBe('Untitled chat')
    expect(captured?.items.find((item) => item.id === 'c7')?.href).toBe('/app/projects/p1/chat?session=c7')
    expect(captured?.allHref).toBe('/app/projects/p1/chat')
  })

  test('a chat the agent started takes no place among the person’s own, and stands while it is open (KAN-91)', () => {
    const task = conversation('task', day(10), { startedByAgent: true })
    useChatStore.setState({ conversations: [...useChatStore.getState().conversations, task] })
    show('/app/projects/p1/chat')
    expect(captured?.items.map((item) => item.id)).not.toContain('task')

    act(() => useChatStore.setState({ currentConversation: task }))
    expect(captured?.items[0]?.id).toBe('task')
  })

  test('the chat of a run the list does not hold still counts as an open chat, so "New chat" is not marked', () => {
    show('/app/projects/p1/chat')
    act(() => useChatStore.setState({ currentConversation: conversation('unlisted-run', day(10), { startedByAgent: true }) }))
    expect(captured?.items.some((item) => item.current)).toBe(false)
    expect(captured?.chatOpen).toBe(true)
    show('/app/projects/p1/files')
    expect(captured?.chatOpen).toBe(false)
  })

  test('Persönlich lists only the chats without a project, and its „Alle Chats“ is the personal chat', () => {
    useChatStore.setState({
      conversations: [
        ...useChatStore.getState().conversations,
        conversation('alone', day(10), { projectId: null }),
        conversation('shared-alone', day(11), { projectId: null, shared: true }),
      ],
    })
    show('/app/personal-shelf')
    expect(captured?.items.map((item) => [item.id, item.shared])).toEqual([
      ['shared-alone', true],
      ['alone', false],
    ])
    expect(captured?.items.find((item) => item.id === 'alone')?.href).toBe('/app/personal/chat?session=alone')
    expect(captured?.allHref).toBe('/app/personal/chat')
  })

  test('each side asks the server for its own newest chats', () => {
    show('/app/personal-shelf')
    expect(loadServerConversations).toHaveBeenNthCalledWith(1, undefined, 'personal')
    loadServerConversations.mockClear()
    show('/app/projects/p1/files')
    expect(loadServerConversations).toHaveBeenNthCalledWith(1, 'p1', 'project')
  })

  test('another person signing in while the rail stays mounted asks for their side again', () => {
    show('/app/personal-shelf')
    loadServerConversations.mockClear()
    act(() => useChatStore.setState({ currentUserId: 'u2' }))
    expect(loadServerConversations).toHaveBeenCalledWith(undefined, 'personal')
  })

  test('the open chat is current on the chat route only', () => {
    show('/app/projects/p1/files')
    expect(captured?.items.some((item) => item.current)).toBe(false)
    show('/app/projects/p1/chat')
    expect(captured?.items.filter((item) => item.current).map((item) => item.id)).toEqual(['c6'])
  })

  test('a chat the reader may no longer read keeps its neutral title (ADR-0088)', () => {
    useChatStore.setState({ conversations: [conversation('locked', day(9), { title: '', contentLocked: true })] })
    show('/app/projects/p1/files')
    expect(captured?.items.map((item) => item.title)).toEqual(['Shared chat'])
  })

  test('on the chat route a row switches the store’s thread, elsewhere the link alone carries it', () => {
    show('/app/projects/p1/files')
    act(() => captured?.onOpen?.('c4'))
    expect(selectConversation).not.toHaveBeenCalled()
    show('/app/projects/p1/chat')
    act(() => captured?.onOpen?.('other-project'))
    expect(selectConversation).not.toHaveBeenCalled()
    act(() => captured?.onOpen?.('c4'))
    expect(selectConversation).toHaveBeenCalledWith('c4')
  })

  test('a pressed chat is the open one at once, before its page has come, until something else is opened', () => {
    const current = (): string[] => (captured?.items ?? []).filter((item) => item.current).map((item) => item.id)
    show('/app/projects/p1/files')
    act(() => captured?.onOpen?.('c4'))
    expect(current()).toEqual(['c4'])
    expect(captured?.chatOpen).toBe(true)
    expect(captured?.openingPath).toBe('/app/projects/p1/chat')

    act(() => useRailSide.getState().begin({ mode: 'project', projectId: 'p1', path: '/app/projects/p1/files' }))
    expect(current()).toEqual([])
    expect(captured?.openingPath).toBeUndefined()
    act(() => useRailSide.getState().settle())
  })

  test('on a page of the office the chats of the side they came from stay, none of them open', () => {
    show('/app/inbox', { lastSide: { mode: 'project', projectId: 'p1' } })
    expect(captured?.allHref).toBe('/app/projects/p1/chat')
    expect(captured?.items.map((item) => item.id)).toContain('c4')
    expect(captured?.items.some((item) => item.current)).toBe(false)
  })

  test('a row carries what its chat is doing, so the rail can show it from any page', () => {
    useChatStore.setState({ turns: {}, unseenAnswers: { c5: 'answered' } })
    useChatStore.getState().beginTurn('c4', 'turn-1')
    show('/app/projects/p1/files')
    const activityOf = (id: string) => captured?.items.find((item) => item.id === id)?.activity
    expect(activityOf('c4')).toBe('working')
    expect(activityOf('c5')).toBe('answered')
    expect(activityOf('c6')).toBeNull()
  })

  test('a row renames its chat, and deletes it only after the question, leaving the chat page when it was open', async () => {
    const updateConversationTitle = vi.fn()
    const deleteConversation = vi.fn()
    useChatStore.setState({ projectId: 'p1', updateConversationTitle, deleteConversation })
    const user = userEvent.setup()
    show('/app/projects/p1/chat')

    act(() => captured?.onRename?.('c6', 'Stellplätze'))
    expect(updateConversationTitle).toHaveBeenCalledWith('c6', 'Stellplätze')

    act(() => captured?.onDelete?.('c6'))
    expect(deleteConversation).not.toHaveBeenCalled()
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /delete/i }))

    expect(deleteConversation).toHaveBeenCalledWith('c6')
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/chat')
  })

  describe('five chats a side: those that need the person first, then the newest', () => {
    const many = (count: number, calling: Record<string, ConversationActivity> = {}) => {
      useChatStore.setState({ turns: {}, unseenAnswers: {}, chatOnScreen: null })
      return Array.from({ length: count }, (_, i) =>
        conversation(`m${i}`, day(30 - i), {
          attention: calling[`m${i}`]
            ? {
                messageId: `m${i}-last`,
                saidAt: new Date(),
                waits: calling[`m${i}`] === 'waiting',
                unread: calling[`m${i}`] === 'failed' ? 'failed' : calling[`m${i}`] === 'answered' ? 'answered' : null,
              }
            : null,
        })
      )
    }
    const listed = () => captured?.items.map((item) => item.id)

    test('the five newest when none calls', () => {
      useChatStore.setState({ conversations: many(12), currentConversation: null })
      show('/app/projects/p1/files')
      expect(RAIL_CHAT_LIMIT).toBe(5)
      expect(listed()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4'])
    })

    test('an old chat that waits or whose answer broke off stands on top; an unread answer keeps its place in time', () => {
      useChatStore.setState({ conversations: many(12, { m9: 'waiting', m7: 'failed', m2: 'answered' }), currentConversation: null })
      show('/app/projects/p1/files')
      expect(listed()).toEqual(['m7', 'm9', 'm0', 'm1', 'm2'])
      expect(captured?.items.map((item) => item.activity)).toEqual(['failed', 'waiting', null, null, 'answered'])
    })

    test('more than five that need the person are all listed', () => {
      const all: Record<string, ConversationActivity> = Object.fromEntries([3, 4, 5, 6, 7, 8].map((n) => [`m${n}`, 'waiting']))
      useChatStore.setState({ conversations: many(12, all), currentConversation: null })
      show('/app/projects/p1/files')
      expect(listed()).toEqual(['m3', 'm4', 'm5', 'm6', 'm7', 'm8'])
    })

    test('the open chat stays when it is older: the four newest and it', () => {
      const chats = many(12)
      useChatStore.setState({ conversations: chats, currentConversation: chats[10]! })
      show('/app/projects/p1/chat')
      expect(listed()).toEqual(['m0', 'm1', 'm2', 'm3', 'm10'])
      expect(captured?.items.at(-1)?.current).toBe(true)
    })
  })

  describe('news from elsewhere', () => {
    const waiting = { messageId: 'last', saidAt: new Date(), waits: true, unread: null }

    test('the switch learns how many of the person’s own chats wait on the side it leads to', () => {
      recordRecentProject('p1')
      useChatStore.setState({
        turns: {},
        conversations: [
          conversation('mine', day(9), { attention: waiting }),
          conversation('by-the-agent', day(9), { attention: waiting, startedByAgent: true }),
          conversation('other-project', day(9), { projectId: 'p2', attention: waiting }),
          conversation('personal', day(9), { projectId: null, attention: waiting }),
          conversation('quiet', day(9)),
        ],
      })
      show('/app/personal-shelf')
      expect(captured?.callingOnOtherSide).toBe(1)
      show('/app/projects/p2/files')
      expect(captured?.callingOnOtherSide).toBe(1)
    })

    test('something said on another device loads both sides again, once for several events, and never for the chat being read', async () => {
      vi.useFakeTimers()
      onTestFinished(() => void vi.useRealTimers())
      const expireServerSides = vi.fn()
      useChatStore.setState({ expireServerSides, chatOnScreen: 'c1' })
      const said = (conversationId: string): CollaborationEvent => ({ kind: 'conversation.message', conversationId, authorUserId: null, messageId: 'm' })
      recordRecentProject('p1')
      show('/app/projects/p1/files')
      loadServerConversations.mockClear()

      act(() => live.onEvent?.(said('c1')))
      act(() => void vi.advanceTimersByTime(2_000))
      expect(loadServerConversations).not.toHaveBeenCalled()

      act(() => {
        live.onEvent?.(said('c2'))
        live.onEvent?.(said('c3'))
        live.onRefresh?.()
      })
      act(() => void vi.advanceTimersByTime(2_000))
      expect(expireServerSides).toHaveBeenCalledOnce()
      expect(loadServerConversations.mock.calls).toEqual([
        ['p1', 'project'],
        [undefined, 'personal'],
      ])
    })
  })

  describe('only what the server confirms for the side, and never an unsent chat', () => {
    test('a chat nobody has written in is not listed, on either side', () => {
      useChatStore.setState({
        conversations: [conversation('sent', day(8)), conversation('draft', day(9), { title: '' })],
        currentConversation: null,
      })
      show('/app/projects/p1/files')
      expect(captured?.items.map((item) => item.id)).toEqual(['sent'])
    })

    test('a row the server no longer returns for the side is dropped: a stale or deleted chat does not come back', () => {
      useChatStore.setState({
        conversations: [conversation('kept', day(8)), conversation('gone', day(9))],
        currentConversation: null,
        serverSides: { 'project:p1': { ids: ['kept'], since: +day(20) } },
      })
      show('/app/projects/p1/files', { confirmed: false })
      expect(captured?.items.map((item) => item.id)).toEqual(['kept'])
    })

    test('a chat started after the server answered stays, until the next answer includes it', () => {
      useChatStore.setState({
        conversations: [conversation('kept', day(8)), conversation('new', day(21))],
        currentConversation: null,
        serverSides: { 'project:p1': { ids: ['kept'], since: +day(20) } },
      })
      show('/app/projects/p1/files', { confirmed: false })
      expect(captured?.items.map((item) => item.id)).toEqual(['new', 'kept'])
    })

    test('before the server has answered for the side, only the open chat stands', () => {
      useChatStore.setState({ conversations: [conversation('local', day(8))], currentConversation: null, serverSides: {} })
      show('/app/projects/p1/files', { confirmed: false })
      expect(captured).not.toBeNull()
      expect(captured?.items).toEqual([])
    })
  })

  describe('switching the side (the rail’s transition)', () => {
    beforeEach(() => {
      useRailSide.getState().settle()
      useChatStore.setState({
        conversations: [
          conversation('mine-personal', day(9), { projectId: null }),
          conversation('in-p1', day(8), { projectId: 'p1' }),
        ],
      })
    })

    test('the other side’s chats stand at once, never an empty list, before the route lands', () => {
      show('/app/personal-shelf')
      expect(captured?.items.map((item) => item.id)).toEqual(['mine-personal'])

      act(() => useRailSide.getState().begin({ mode: 'project', projectId: 'p1', path: '/app/projects/p1/chat' }))

      expect(captured?.items.map((item) => item.id)).toEqual(['in-p1'])
      expect(captured?.allHref).toBe('/app/projects/p1/chat')
    })

    test('mounting the rail warms the other side’s chats once, beside its own', () => {
      recordRecentProject('p1')
      show('/app/personal-shelf')
      expect(loadServerConversations.mock.calls).toEqual([
        [undefined, 'personal'],
        ['p1', 'project'],
      ])
    })

    test('a project last opened in another office is not warmed: its chats would answer 404 here', () => {
      recordRecentProject('p1')
      recordRecentProject('other-office')
      show('/app/personal-shelf')
      expect(loadServerConversations.mock.calls).toEqual([
        [undefined, 'personal'],
        ['p1', 'project'],
      ])
    })
  })
})
