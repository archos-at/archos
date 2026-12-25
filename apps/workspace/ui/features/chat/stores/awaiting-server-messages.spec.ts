import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: {
    getState: () => ({
      enabledDataSourceIds: ['web_search'],
      availableDataSources: [{ id: 'web_search' }],
      setEnabledDataSources: vi.fn(),
    }),
  },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({
  discardSessionDocumentsResources: vi.fn(),
}))

const client = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  create: vi.fn().mockResolvedValue({}),
  updateTitle: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
  listMessages: vi.fn(),
  listReadableMessages: vi.fn(async function (this: { listMessages: (id: string) => Promise<unknown[]> }, id: string) {
    return { messages: await this.listMessages(id) }
  }),
  createMessage: vi.fn().mockResolvedValue({}),
  createMessages: vi.fn(),
  newestFrameAge: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))

import { useChatStore } from '../store'
import { forgetSideLoads } from './session-server-sync'
import type { Conversation } from '../types'
import {
  chatIndexKey,
  chatMessagesKey,
  clearAwaitingServerMessages,
  isAwaitingServerMessages,
} from './chat-storage'

const STORE = 'chat-store'
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

const openConversation: Conversation = {
  id: 's_open',
  userId: 'u1',
  projectId: null,
  title: 'open',
  messages: [
    { id: 'o1', role: 'user', content: 'hi', timestamp: new Date('2026-02-01'), messageType: 'user' },
  ],
  createdAt: new Date('2026-02-01'),
  updatedAt: new Date('2026-02-01'),
}

const serverListing = [
  {
    id: 's_srv',
    title: 'Vom Server',
    projectId: null,
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
]

const reload = async (id: string) => {
  clearAwaitingServerMessages(id)
  await useChatStore.persist.rehydrate()
}

const openAndLeaveBeforeTheHistory = async (id: string) => {
  let resolve!: (rows: unknown[]) => void
  client.listMessages.mockReturnValue(new Promise((r) => (resolve = r)))
  useChatStore.getState().selectConversation(id)
  useChatStore.getState().selectConversation('s_open')
  await flush()
  return resolve
}

describe('a conversation the server listed without its messages', () => {
  beforeEach(() => {
    forgetSideLoads()
    localStorage.clear()
    vi.clearAllMocks()
    useChatStore.setState({
      currentUserId: 'u1',
      conversations: [openConversation],
      currentConversation: openConversation,
      projectId: null,
      isStreaming: false,
      isLoading: false,
      pendingInteraction: null,
      composerDrafts: {},
    })
    client.list.mockResolvedValue(serverListing)
  })

  it('stays awaiting across a reload, and is never deleted on the server', async () => {
    await useChatStore.getState().loadServerConversations()
    expect(isAwaitingServerMessages('s_srv')).toBe(true)
    useChatStore.getState().updateConversationTitle('s_open', 'renamed')

    expect(localStorage.getItem(chatMessagesKey(STORE, 's_srv'))).toBeNull()
    const index = JSON.parse(localStorage.getItem(chatIndexKey(STORE))!)
    expect(index.state.awaitingServerMessages).toEqual(['s_srv'])

    await reload('s_srv')
    expect(isAwaitingServerMessages('s_srv')).toBe(true)

    const resolve = await openAndLeaveBeforeTheHistory('s_srv')
    expect(client.delete).not.toHaveBeenCalled()
    expect(useChatStore.getState().conversations.map((c) => c.id)).toContain('s_srv')
    resolve([])
    await flush()
  })

  it('reads a stored empty list as not loaded (storage the regression already wrote)', async () => {
    await useChatStore.getState().loadServerConversations()
    useChatStore.getState().updateConversationTitle('s_open', 'renamed')
    localStorage.setItem(chatMessagesKey(STORE, 's_srv'), '[]')
    const index = JSON.parse(localStorage.getItem(chatIndexKey(STORE))!)
    delete index.state.awaitingServerMessages
    localStorage.setItem(chatIndexKey(STORE), JSON.stringify(index))

    await reload('s_srv')
    expect(isAwaitingServerMessages('s_srv')).toBe(true)

    const resolve = await openAndLeaveBeforeTheHistory('s_srv')
    expect(client.delete).not.toHaveBeenCalled()
    resolve([])
    await flush()
  })

  it('is discarded only once the server has confirmed it is empty', async () => {
    await useChatStore.getState().loadServerConversations()
    client.listMessages.mockResolvedValue([])

    useChatStore.getState().selectConversation('s_srv')
    await flush()
    expect(isAwaitingServerMessages('s_srv')).toBe(false)
    useChatStore.getState().selectConversation('s_open')

    await flush()
    expect(client.delete).toHaveBeenCalledWith('s_srv', { onlyIfEmpty: true })
  })

  it.each([
    ['the thread of a task, which holds only the report', 's_task', { startedByAgent: true }],
    ['a chat whose messages are locked for the reader', 's_locked', { contentLocked: true }],
  ])('is kept when left: %s', async (_kind, id, row) => {
    client.list.mockResolvedValue([{ ...serverListing[0], ...row, id }])
    await useChatStore.getState().loadServerConversations()
    client.listMessages.mockResolvedValue([])

    useChatStore.getState().selectConversation(id)
    await flush()
    expect(useChatStore.getState().currentConversation?.id).toBe(id)
    useChatStore.getState().startNewSessionDraft()

    await flush()
    expect(client.delete).not.toHaveBeenCalled()
  })

  it('is not discarded while its history is still being fetched', async () => {
    const empty: Conversation = { ...openConversation, id: 's_local', messages: [] }
    useChatStore.setState({ conversations: [openConversation, empty] })

    const resolve = await openAndLeaveBeforeTheHistory('s_local')
    expect(client.delete).not.toHaveBeenCalled()
    resolve([])
    await flush()
  })
})
