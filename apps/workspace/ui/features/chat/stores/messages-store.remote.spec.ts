import { describe, test, expect, beforeEach, vi } from 'vitest'
import { useChatStore } from '../store'
import type { ChatMessage, Conversation } from '../types'
import type { MessagesSlice } from './messages-store'
import { PRODUCT_NAME } from '@/lib/brand'

const mockLayoutState = vi.hoisted(() => ({
  enabledDataSourceIds: ['web_search'],
  availableDataSources: [{ id: 'web_search' }],
  setEnabledDataSources: vi.fn(),
}))
vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => mockLayoutState },
}))

const mockConversationsClient = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue([]),
  get: vi.fn().mockResolvedValue(undefined),
  create: vi.fn().mockResolvedValue(undefined),
  updateTitle: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
  listMessages: vi.fn().mockResolvedValue([]),
  createMessage: vi.fn().mockResolvedValue(undefined),
  createMessages: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/adapters/api/conversations-client', () => ({
  conversationsClient: mockConversationsClient,
}))

const CONVERSATION_ID = 's_conv_1'

const at = (minute: number): Date => new Date(`2026-07-29T09:0${minute}:00.000Z`)

const message = (id: string, overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role: 'user',
  content: `message ${id}`,
  timestamp: at(1),
  messageType: 'user',
  ...overrides,
})

const seed = (messages: ChatMessage[]): Conversation => {
  const conversation: Conversation = {
    id: CONVERSATION_ID,
    userId: 'user_me',
    projectId: 'p1',
    title: 'Brandschutz',
    messages,
    createdAt: at(0),
    updatedAt: at(0),
  }
  useChatStore.setState({
    currentUserId: 'user_me',
    conversations: [conversation],
    currentConversation: conversation,
  })
  return conversation
}

const messagesNow = (): ChatMessage[] =>
  useChatStore.getState().conversations.find((c) => c.id === CONVERSATION_ID)?.messages ?? []

const insertRemoteMessages = (
  conversationId: string,
  messages: ChatMessage[],
  options?: { replace?: boolean }
): void => {
  const store = useChatStore.getState() as unknown as Pick<MessagesSlice, 'insertRemoteMessages'>
  store.insertRemoteMessages(conversationId, messages, options)
}

describe('insertRemoteMessages', () => {
  beforeEach(() => {
    useChatStore.persist.clearStorage()
    useChatStore.setState({
      conversations: [],
      currentConversation: null,
      currentUserId: null,
      isStreaming: false,
      isLoading: false,
      currentUserMessageId: null,
      turns: {},
    })
    mockConversationsClient.createMessage.mockClear()
    mockConversationsClient.createMessages.mockClear()
  })

  test('skips ids already present — an echo of our own write renders once', () => {
    seed([message('m1', { content: 'my optimistic echo' })])

    insertRemoteMessages(CONVERSATION_ID, [message('m1', { content: 'the persisted copy' })])

    expect(messagesNow()).toHaveLength(1)
    expect(messagesNow()[0].content).toBe('my optimistic echo')
  })

  test('folds the server facts (author, mentions) onto a message we already hold', () => {
    seed([message('m1')])

    insertRemoteMessages(CONVERSATION_ID, [
      message('m1', {
        authorUserId: 'user_anna',
        authorName: 'Anna Berger',
        mentions: [{ targetId: 'agent:piloti', display: PRODUCT_NAME }],
        addressees: { agent: true, users: [] },
      }),
    ])

    const stored = messagesNow()[0]
    expect(stored.authorUserId).toBe('user_anna')
    expect(stored.authorName).toBe('Anna Berger')
    expect(stored.mentions).toEqual([{ targetId: 'agent:piloti', display: PRODUCT_NAME }])
    expect(stored.addressees).toEqual({ agent: true, users: [] })
  })

  test('takes from the server what this copy lacks, and keeps every decision and text it already holds', () => {
    const decided = (decision: 'accepted' | 'rejected', minute: number) => ({ decision, decidedAt: at(minute).toISOString() }) as never
    seed([message('a', { role: 'assistant', content: 'here', cardInteractions: { 'draft-0': decided('accepted', 1) }, confidencePending: true })])

    const check = { status: 'unavailable' as const, findings: [] }
    insertRemoteMessages(CONVERSATION_ID, [
      message('a', {
        role: 'assistant',
        content: 'there',
        cardInteractions: { 'draft-0': decided('rejected', 2), 'draft-1': decided('accepted', 3) },
        isPromptResponded: true,
        promptResponse: 'Ja',
        sourceDeletedAt: at(4).toISOString(),
        answerConfidence: 'high',
        confidenceCheck: check,
      }),
    ])

    expect(messagesNow()[0]).toMatchObject({
      content: 'here',
      cardInteractions: { 'draft-0': decided('accepted', 1), 'draft-1': decided('accepted', 3) },
      isPromptResponded: true,
      promptResponse: 'Ja',
      sourceDeletedAt: at(4).toISOString(),
      answerConfidence: 'high',
      confidenceCheck: check,
    })
    expect(messagesNow()[0].confidencePending).toBeUndefined()
  })

  test('takes the server’s run ledger when it is newer — the copy the spinner and „Recherche läuft" read', () => {
    const live = {
      runId: 'run-1',
      status: 'running' as const,
      phases: [{ phase: 'researching' as const, startedAt: at(1).toISOString() }],
      steps: [],
      startedAt: at(1).toISOString(),
      updatedAt: at(1).toISOString(),
    }
    const ended = { ...live, status: 'failed' as const, updatedAt: at(5).toISOString() }
    seed([message('run', { role: 'assistant', runLedger: live })])

    insertRemoteMessages(CONVERSATION_ID, [message('run', { role: 'assistant', runLedger: { ...live, updatedAt: at(0).toISOString() } })])
    expect(messagesNow()[0].runLedger).toEqual(live)

    insertRemoteMessages(CONVERSATION_ID, [message('run', { role: 'assistant', runLedger: ended })])
    expect(messagesNow()[0].runLedger).toEqual(ended)
  })

  test('orders by timestamp, then by id (spec CC-11)', () => {
    seed([message('b', { timestamp: at(3) })])

    insertRemoteMessages(CONVERSATION_ID, [
      message('c', { timestamp: at(4) }),
      message('a', { timestamp: at(3) }),
    ])

    expect(messagesNow().map((m) => m.id)).toEqual(['a', 'b', 'c'])
  })

  test('keeps the streaming answer under its question when this computer’s clock is three minutes behind', () => {
    seed([
      message('question', { timestamp: at(1) }),
      message('answer', { role: 'assistant', messageType: 'agent_response', isStreaming: true, timestamp: at(1) }),
    ])

    insertRemoteMessages(CONVERSATION_ID, [message('earlier', { timestamp: at(3) }), message('question', { timestamp: at(4) })])

    expect(messagesNow().map((m) => m.id)).toEqual(['earlier', 'question', 'answer'])
  })

  test('never touches turn state, and never persists back to the server', () => {
    seed([message('m1')])
    useChatStore.setState({
      isStreaming: true,
      isLoading: true,
      currentUserMessageId: 'm1',
    })

    insertRemoteMessages(CONVERSATION_ID, [message('m2', { timestamp: at(2) })])

    const state = useChatStore.getState()
    expect(state.isStreaming).toBe(true)
    expect(state.isLoading).toBe(true)
    expect(state.currentUserMessageId).toBe('m1')
    expect(mockConversationsClient.createMessage).not.toHaveBeenCalled()
    expect(mockConversationsClient.createMessages).not.toHaveBeenCalled()
  })

  test('an arriving message counts as activity; a corrected one does not reshuffle the list', () => {
    seed([message('m1')])
    const before = useChatStore.getState().conversations[0].updatedAt

    insertRemoteMessages(CONVERSATION_ID, [message('m1', { authorName: 'Anna Berger' })])
    expect(useChatStore.getState().conversations[0].updatedAt).toBe(before)

    insertRemoteMessages(CONVERSATION_ID, [message('m2', { timestamp: at(2) })])
    expect(useChatStore.getState().conversations[0].updatedAt).not.toBe(before)
  })

  test('mirrors into both the conversations list and currentConversation', () => {
    seed([message('m1')])

    insertRemoteMessages(CONVERSATION_ID, [message('m2', { timestamp: at(2) })])

    const state = useChatStore.getState()
    expect(state.conversations[0].messages.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(state.currentConversation?.messages).toBe(state.conversations[0].messages)
  })

  test('leaves another conversation alone', () => {
    seed([message('m1')])
    const other: Conversation = {
      id: 's_other',
      userId: 'user_me',
      projectId: 'p1',
      title: 'Other',
      messages: [message('o1')],
      createdAt: at(0),
      updatedAt: at(0),
    }
    useChatStore.setState({ conversations: [...useChatStore.getState().conversations, other] })

    insertRemoteMessages(CONVERSATION_ID, [message('m2', { timestamp: at(2) })])

    expect(
      useChatStore.getState().conversations.find((c) => c.id === 's_other')?.messages.map((m) => m.id)
    ).toEqual(['o1'])
  })

  test('ignores an unknown conversation instead of inventing one', () => {
    seed([message('m1')])

    insertRemoteMessages('s_nope', [message('x')])

    expect(useChatStore.getState().conversations).toHaveLength(1)
    expect(messagesNow().map((m) => m.id)).toEqual(['m1'])
  })

  describe('replace (the load-on-open path)', () => {
    test('drops a stale local-only message the server does not know about', () => {
      seed([message('stale', { timestamp: at(1) })])

      insertRemoteMessages(CONVERSATION_ID, [message('m1', { timestamp: at(3) })], {
        replace: true,
      })

      expect(messagesNow().map((m) => m.id)).toEqual(['m1'])
    })

    test('keeps an in-flight streaming bubble, which the server has not been told about', () => {
      seed([
        message('live', {
          role: 'assistant',
          messageType: 'agent_response',
          isStreaming: true,
          timestamp: at(1),
        }),
      ])

      insertRemoteMessages(CONVERSATION_ID, [message('m1', { timestamp: at(3) })], {
        replace: true,
      })

      expect(messagesNow().map((m) => m.id)).toEqual(['live', 'm1'])
    })

    test('keeps a local message newer than the server snapshot (the just-sent turn)', () => {
      seed([message('just-sent', { timestamp: at(5) })])

      insertRemoteMessages(CONVERSATION_ID, [message('m1', { timestamp: at(3) })], {
        replace: true,
      })

      expect(messagesNow().map((m) => m.id)).toEqual(['m1', 'just-sent'])
    })

    test('an empty server history never wipes a thread', () => {
      seed([message('m1'), message('m2', { timestamp: at(2) })])

      insertRemoteMessages(CONVERSATION_ID, [], { replace: true })

      expect(messagesNow().map((m) => m.id)).toEqual(['m1', 'm2'])
    })
  })
})
