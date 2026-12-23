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
  create: vi.fn().mockResolvedValue(undefined),
  updateTitle: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
  listMessages: vi.fn(),
  listReadableMessages: vi.fn(async function (this: { listMessages: (id: string) => Promise<unknown[]> }, id: string) {
    return { messages: await this.listMessages(id) }
  }),
  createMessage: vi.fn().mockResolvedValue(undefined),
  createMessages: vi.fn(),
  newestFrameAge: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))

import { useChatStore } from '../store'
import { forgetSideLoads } from './session-server-sync'
import type { ChatMessage, Conversation } from '../types'

const ASKED_AT = '2026-07-01T10:00:00.000Z'
const ANSWERED_AT = '2026-07-01T10:00:20.000Z'
const ASKED_AGAIN_AT = '2026-07-01T11:00:00.000Z'
const ANSWERED_AGAIN_AT = '2026-07-01T11:00:20.000Z'

const row = (id: string, role: 'user' | 'assistant', content: string, createdAt: string) => ({
  id,
  conversationId: 's_plan',
  role,
  content,
  metadata: { messageType: role === 'user' ? 'user' : 'agent_response' },
  createdAt,
})

const firstTurnOnServer = [
  row('q1', 'user', 'Wie groß ist Zimmer 1.05?', ASKED_AT),
  row('a1', 'assistant', 'Zimmer 1.05 hat 11,84 m².', ANSWERED_AT),
]
const bothTurnsOnServer = [
  ...firstTurnOnServer,
  row('q2', 'user', 'Wie breit ist die Tür zum Bad 0.05?', ASKED_AGAIN_AT),
  row('a2', 'assistant', 'Die Tür zum Bad 0.05 ist 0,80 m breit.', ANSWERED_AGAIN_AT),
]

const local = (id: string, role: 'user' | 'assistant', content: string, at: string): ChatMessage => ({
  id,
  role,
  content,
  timestamp: new Date(at),
  messageType: role === 'user' ? 'user' : 'agent_response',
})

const staleCopy = (): Conversation => ({
  id: 's_plan',
  userId: 'u1',
  projectId: null,
  title: 'Räume und Flächen im Plan',
  messages: [
    local('q1', 'user', 'Wie groß ist Zimmer 1.05?', ASKED_AT),
    local('a1', 'assistant', 'Zimmer 1.05 hat 11,84 m².', ANSWERED_AT),
  ],
  createdAt: new Date(ASKED_AT),
  updatedAt: new Date(ANSWERED_AT),
})

const other: Conversation = {
  id: 's_other',
  userId: 'u1',
  projectId: null,
  title: 'Steckdosen zählen',
  messages: [local('o1', 'user', 'Wie viele Steckdosen?', ASKED_AT)],
  createdAt: new Date(ASKED_AT),
  updatedAt: new Date(ASKED_AT),
}

const deferred = () => {
  let answer!: (rows: unknown[]) => void
  const promise = new Promise<unknown[]>((resolve) => (answer = resolve))
  return { promise, answer }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const open = () => useChatStore.getState().currentConversation!
const fetchedFor = (id: string) => client.listMessages.mock.calls.filter(([asked]) => asked === id).length
const serve = (rows: unknown[] | Promise<unknown[]>) =>
  client.listMessages.mockImplementation(async (id: string) => (id === 's_plan' ? rows : []))

beforeEach(() => {
  forgetSideLoads()
  localStorage.clear()
  vi.clearAllMocks()
  client.list.mockResolvedValue([])
  client.listMessages.mockResolvedValue([])
  const plan = staleCopy()
  useChatStore.setState({
    currentUserId: 'u1',
    conversations: [plan, other],
    currentConversation: other,
    projectId: null,
    isStreaming: false,
    isLoading: false,
    pendingInteraction: null,
    pendingMessagesFor: null,
    resumableTurn: null,
    turns: {},
    composerDrafts: {},
  })
})

describe('a chat reopened with an older copy in this browser', () => {
  it('shows the server’s newer question and answer under the ones it already had', async () => {
    serve(bothTurnsOnServer)

    useChatStore.getState().selectConversation('s_plan')

    await vi.waitFor(() => expect(open().messages).toHaveLength(4))
    expect(open().messages.map((message) => message.id)).toEqual(['q1', 'a1', 'q2', 'a2'])
    expect(open().messages.at(-1)?.content).toBe('Die Tür zum Bad 0.05 ist 0,80 m breit.')
    expect(useChatStore.getState().conversations.find((c) => c.id === 's_plan')?.messages).toHaveLength(4)
  })

  it('takes the steps of a turn that ran on after the reader left, and keeps its own when it saw more', async () => {
    const step = (id: string) => ({ id, userMessageId: 'q1', timestamp: ASKED_AT, isComplete: true, kind: 'tool' as const, tool: 'search' })
    const [asked, answered] = firstTurnOnServer
    const stored = (ids: string[]) => [{ ...asked!, metadata: { ...asked!.metadata, provenance: { thinkingSteps: ids.map(step) } } }, answered!]
    const stepsShown = () => open().messages[0]!.thinkingSteps?.map(({ id }) => id)

    serve(stored(['s1', 's2']))
    useChatStore.getState().selectConversation('s_plan')
    await vi.waitFor(() => expect(stepsShown()).toEqual(['s1', 's2']))

    useChatStore.getState().selectConversation('s_other')
    serve(stored(['s1']))
    useChatStore.getState().selectConversation('s_plan')
    await vi.waitFor(() => expect(fetchedFor('s_plan')).toBe(2))
    await flush()
    expect(stepsShown()).toEqual(['s1', 's2'])
  })

  it('opens at once from the copy, never as loading, and keeps the rows the reader is on', async () => {
    const server = deferred()
    serve(server.promise)
    const shown = staleCopy().messages.length
    const pending: (string | null)[] = []
    const stop = useChatStore.subscribe((state) => pending.push(state.pendingMessagesFor))

    useChatStore.getState().selectConversation('s_plan')
    const before = open().messages
    expect(before).toHaveLength(shown)

    server.answer(bothTurnsOnServer)
    await vi.waitFor(() => expect(open().messages).toHaveLength(4))
    stop()

    expect(pending).not.toContain('s_plan')
    expect(open().messages[0]).toBe(before[0])
    expect(open().messages[1]).toBe(before[1])
  })

  it('takes an answer whose folder’s traces were removed meanwhile as the server holds it: without its text', async () => {
    const [question, answer] = firstTurnOnServer
    const removed = { folderId: 'f1', at: '2026-07-02T08:00:00.000Z' }
    serve([question, { ...answer, content: '', metadata: { messageType: 'agent_response', sourceRemoved: removed } }])

    useChatStore.getState().selectConversation('s_plan')

    await vi.waitFor(() => expect(open().messages[1]).toMatchObject({ content: '', erasedAt: removed.at }))
    expect(open().messages[0]?.content).toBe('Wie groß ist Zimmer 1.05?')
  })

  it('changes nothing on screen when the server holds nothing newer', async () => {
    serve(firstTurnOnServer)

    useChatStore.getState().selectConversation('s_plan')
    const before = open().messages
    await vi.waitFor(() => expect(fetchedFor('s_plan')).toBe(1))
    await flush()

    expect(open().messages).toBe(before)
  })
})

describe('a turn still streaming in this tab', () => {
  const streaming = (): ChatMessage => ({ ...local('a2', 'assistant', 'Die Tür zum', ANSWERED_AGAIN_AT), isStreaming: true })

  it('is not cut: the reopen leaves its words and its run alone', async () => {
    const plan = { ...staleCopy(), messages: [...staleCopy().messages, local('q2', 'user', 'Wie breit ist die Tür?', ASKED_AGAIN_AT), streaming()] }
    useChatStore.setState({ conversations: [plan, other] })
    useChatStore.getState().beginTurn('s_plan', 'q2')
    serve(bothTurnsOnServer)
    const answerBefore = plan.messages.at(-1)

    useChatStore.getState().selectConversation('s_plan')
    await flush()

    expect(fetchedFor('s_plan')).toBe(0)
    expect(open().messages.at(-1)).toBe(answerBefore)
    expect(open().messages.at(-1)).toMatchObject({ content: 'Die Tür zum', isStreaming: true })
    expect(useChatStore.getState().turns.q2?.phase).toBe('running')
  })

  it('keeps a question sent while the catch-up was on its way, and its turn keeps running', async () => {
    const server = deferred()
    serve(server.promise)

    useChatStore.getState().selectConversation('s_plan')
    const sent = useChatStore.getState().addUserMessage('Und die Tür zum Flur?')
    useChatStore.getState().beginTurn('s_plan', sent.id)

    server.answer(bothTurnsOnServer)
    await vi.waitFor(() => expect(open().messages).toHaveLength(5))

    expect(open().messages.map((message) => message.id)).toEqual(['q1', 'a1', 'q2', 'a2', sent.id])
    expect(useChatStore.getState().turns[sent.id]?.phase).toBe('running')
    expect(useChatStore.getState().isLoading).toBe(true)
    expect(useChatStore.getState().resumableTurn).toBeNull()
  })

  it('leaves the answer of a turn resumed while the catch-up was on its way to its stream', async () => {
    const plan = { ...staleCopy(), messages: [...staleCopy().messages, local('q2', 'user', 'Wie breit ist die Tür?', ASKED_AGAIN_AT)] }
    useChatStore.setState({ conversations: [plan, other] })
    const server = deferred()
    serve(server.promise)

    useChatStore.getState().selectConversation('s_plan')
    const before = open().messages
    useChatStore.getState().beginTurn('s_plan', 'q2')
    server.answer(bothTurnsOnServer)
    await vi.waitFor(() => expect(fetchedFor('s_plan')).toBe(1))
    await flush()

    expect(open().messages).toBe(before)
    expect(open().messages.map((message) => message.id)).toEqual(['q1', 'a1', 'q2'])
    expect(useChatStore.getState().turns.q2?.phase).toBe('running')
  })

  it('catches up on the next reopen once the turn has ended', async () => {
    useChatStore.getState().beginTurn('s_plan', 'q_elsewhere')
    serve(bothTurnsOnServer)
    useChatStore.getState().selectConversation('s_plan')
    await flush()
    expect(fetchedFor('s_plan')).toBe(0)

    useChatStore.setState({ turns: {} })
    useChatStore.getState().selectConversation('s_other')
    useChatStore.getState().selectConversation('s_plan')

    await vi.waitFor(() => expect(open().messages.map((message) => message.id)).toEqual(['q1', 'a1', 'q2', 'a2']))
  })
})

describe('a turn the server finished while this browser was away', () => {
  it('is not resumed over the answer the catch-up brought', async () => {
    const plan = { ...staleCopy(), messages: [...staleCopy().messages, local('q2', 'user', 'Wie breit ist die Tür?', ASKED_AGAIN_AT)] }
    useChatStore.setState({ conversations: [plan, other] })
    const server = deferred()
    serve(server.promise)

    useChatStore.getState().selectConversation('s_plan')
    expect(useChatStore.getState().resumableTurn).toEqual({ conversationId: 's_plan', turnId: 'q2' })

    server.answer(bothTurnsOnServer)
    await vi.waitFor(() => expect(open().messages.at(-1)?.id).toBe('a2'))
    expect(useChatStore.getState().resumableTurn).toBeNull()
  })

  it('is still resumed when the server holds no answer to it yet', async () => {
    const plan = { ...staleCopy(), messages: [...staleCopy().messages, local('q2', 'user', 'Wie breit ist die Tür?', ASKED_AGAIN_AT)] }
    useChatStore.setState({ conversations: [plan, other] })
    serve(bothTurnsOnServer.slice(0, 3))

    useChatStore.getState().selectConversation('s_plan')
    await vi.waitFor(() => expect(fetchedFor('s_plan')).toBe(1))
    await flush()

    expect(useChatStore.getState().resumableTurn).toEqual({ conversationId: 's_plan', turnId: 'q2' })
  })
})
