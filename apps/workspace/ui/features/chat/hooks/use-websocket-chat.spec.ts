// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientMessage, WireEvent } from '@/adapters/api/wire-v2'
import type { TurnSocketOptions, TurnSocketStatus } from '@/adapters/api/turn-socket'
import { eventOf, frameOf, wireEvents } from '@/test-utils/wire-v2-fixtures'
import {
  noteViewerRoom,
  registerViewerActionRunner,
  resetViewerActions,
  setViewerActionsAuto,
  useViewerActionStore,
  type ViewerActionCall,
} from '../lib/viewer-actions'

const sockets = vi.hoisted(() => [] as Array<{ options: TurnSocketOptions; sent: unknown[]; open: boolean; offers: Set<string>; connect: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; reconnect: ReturnType<typeof vi.fn> }>)
vi.mock('@/adapters/api/turn-socket', () => ({
  createTurnSocket: (options: TurnSocketOptions) => {
    const socket = {
      options,
      sent: [] as unknown[],
      open: false,
      offers: new Set<string>(),
      connect: vi.fn(async () => {}),
      close: vi.fn(),
      reconnect: vi.fn(),
    }
    sockets.push(socket)
    return {
      connect: socket.connect,
      close: socket.close,
      reconnect: socket.reconnect,
      send: (message: unknown) => {
        if (!socket.open) return false
        if ((message as { type?: string }).type === 'steer' && !socket.offers.has('steer')) return false
        socket.sent.push(message)
        return true
      },
      accepts: (entry: string) => socket.open && socket.offers.has(entry),
    }
  },
}))
const posthogSessionId = vi.hoisted(() => vi.fn((): string | null => null))
vi.mock('@/lib/analytics/posthog', () => ({ getPosthogSessionId: posthogSessionId, capturePosthog: vi.fn() }))
vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', name: 'Max' }, authRequired: false, isLoading: false }),
}))
vi.mock('@/i18n', () => ({ useTranslations: () => (key: string) => key, getActiveLocale: () => 'de' }))
vi.mock('@/shared/collaboration/thread-sharing', () => ({ useThreadSharing: () => 'private' }))
vi.mock('@/shared/hooks/use-backend-health', () => ({
  checkBackendHealthCached: vi.fn(async () => true),
  invalidateHealthCache: vi.fn(),
}))
const layout = vi.hoisted(() => ({
  sources: {
    enabledDataSourceIds: ['web_search'] as string[],
    availableDataSources: [] as unknown[] | null,
  },
}))
vi.mock('@/features/layout/store', () => ({
  useLayoutStore: {
    getState: () => ({
      ...layout.sources,
      knowledgeLayerAvailable: false,
      setEnabledDataSources: vi.fn(),
    }),
  },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({
  discardSessionDocumentsResources: vi.fn(),
}))
const client = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue([]),
  get: vi.fn().mockResolvedValue(undefined),
  create: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
  listMessages: vi.fn().mockResolvedValue([]),
  createMessage: vi.fn().mockResolvedValue(undefined),
  updateMessageProvenance: vi.fn().mockResolvedValue(undefined),
  updateMessageStages: vi.fn().mockResolvedValue(undefined),
  updateMessagePromptState: vi.fn().mockResolvedValue(undefined),
  cutStoppedAnswer: vi.fn().mockResolvedValue(undefined),
  generateTitle: vi.fn().mockResolvedValue(undefined),
  newestFrameAge: vi.fn().mockResolvedValue(null),
  setTemporary: vi.fn(),
}))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))
const switchChatConnector = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/connector-chat-client', () => ({ switchChatConnector }))

import { capturePosthog } from '@/lib/analytics/posthog'
import { askedFromNotes } from '../asked-from-notes'
import { useChatStore } from '../store'
import { startSavingChats } from '../save-chats'
import { resetUnsaved } from '../lib/unsaved-chats'
import { runningTurnIn } from '../lib/turn-selectors'
import { chooseConnector, resetConnectorChoices } from '../lib/connector-choices'
import { markConversationOnServer, resetConversationsOnServer } from '../conversation-on-server'
import { resetTemporarySettling, setConversationTemporary } from '../lib/temporary-conversation'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import { ACK_TIMEOUT_MS, DELTA_FLUSH_MS, useWebSocketChat } from './use-websocket-chat'
import { RESTORING_NOTE_AFTER_MS, useConnectionRestoring } from '../connection-restoring'
import type { ChatMessage, Conversation } from '../types'
import { focusRegionOf, registerCanvasFocusProvider } from '../lib/canvas-bridge'
import { registerCanvasBeside } from '@/shared/canvas-beside'
import { askFrameOn, dropAskFrame, holdAskFrame, regionOf } from '../ask-frame'
import { heldAskFocusOf } from '../held-ask'
import { useAskedArea } from '../asked-area'

const conversationOf = (id: string, messages: ChatMessage[] = []): Conversation => ({
  id,
  userId: 'user-1',
  title: 'Fluchtweg',
  messages,
  createdAt: new Date('2026-09-25T09:00:00.000Z'),
  updatedAt: new Date('2026-09-25T09:00:00.000Z'),
})
const questionOf = (id: string): ChatMessage => ({
  id,
  role: 'user',
  content: 'Wie lang darf der Fluchtweg sein?',
  timestamp: new Date('2026-09-25T09:00:00.000Z'),
  messageType: 'user',
})

const retarget = (events: WireEvent[], conversationId: string, turnId: string): WireEvent[] =>
  events.map((event) => ({ ...event, conversation_id: conversationId, turn_id: turnId }) as WireEvent)

const socket = () => sockets[sockets.length - 1]!
const status = (next: TurnSocketStatus) =>
  act(() => {
    socket().open = next === 'open'
    socket().options.onStatus?.(next)
  })
const deliver = (events: WireEvent[]) =>
  act(() => {
    for (const event of events) socket().options.onEvent(event)
  })
const sentOf = (type: ClientMessage['type']) =>
  socket().sent.filter((message) => (message as { type: string }).type === type) as Record<string, unknown>[]
const messages = () => useChatStore.getState().currentConversation!.messages
const answering = (conversationId: string): boolean =>
  runningTurnIn(useChatStore.getState().turns, conversationId) !== undefined

const open = (conversation: Conversation) => {
  useChatStore.setState({ conversations: [conversation], currentConversation: conversation })
  const hook = renderHook(() => useWebSocketChat())
  status('open')
  return hook
}

const openTurn = (events: WireEvent[]) => {
  const { conversation_id: conversationId, turn_id: turnId } = events[0]!
  const hook = open(conversationOf(conversationId))
  act(() => {
    const conversation = conversationOf(conversationId, [questionOf(turnId)])
    useChatStore.setState({ conversations: [conversation], currentConversation: conversation })
    useChatStore.getState().beginTurn(conversationId, turnId)
  })
  return hook
}

const answered = wireEvents('turn-answered.jsonl')
const CONVERSATION = answered[0]!.conversation_id

let stopSaving: () => void
beforeEach(() => {
  stopSaving = startSavingChats()
})
afterEach(() => {
  stopSaving()
  resetUnsaved()
})

beforeEach(() => {
  vi.clearAllMocks()
  sockets.length = 0
  localStorage.clear()
  useChatStore.setState({
    currentUserId: 'user-1',
    conversations: [],
    currentConversation: null,
    turns: {},
    unseenAnswers: {},
    resumableTurn: null,
    isStreaming: false,
    isLoading: false,
    pendingInteraction: null,
    currentUserMessageId: null,
    composerDrafts: {},
    composerSubject: null,
  })
  dropAskFrame()
  useAskedArea.setState({ area: null })
})
afterEach(() => vi.useRealTimers())

describe('a question while the temporary switch is being stored', () => {
  afterEach(() => {
    resetTemporarySettling()
    resetConversationsOnServer()
  })

  it('is not asked once it was stopped while it waited', async () => {
    markConversationOnServer(CONVERSATION)
    const { result } = open(conversationOf(CONVERSATION))
    let store!: (conversation: { temporary: boolean }) => void
    client.setTemporary.mockReturnValueOnce(new Promise((resolve) => (store = resolve)))
    act(() => setConversationTemporary(CONVERSATION, true))

    act(() => void result.current.sendMessage('Was liegt im Ordner?'))
    act(() => useChatStore.getState().stopStreaming())
    await act(async () => store({ temporary: true }))

    expect(sentOf('user_message')).toEqual([])
  })
})

describe('a question while a connector is being switched off', () => {
  afterEach(resetConnectorChoices)

  it('goes out only once the server has stored the switch', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    let store!: (state: { connectors: [] }) => void
    switchChatConnector.mockReturnValueOnce(new Promise((resolve) => (store = resolve)))
    void chooseConnector(CONVERSATION, 'drive', false)

    act(() => void result.current.sendMessage('Was liegt im Ordner?'))
    expect(useChatStore.getState()).toMatchObject({ isStreaming: true })
    expect(sentOf('user_message')).toEqual([])

    await act(async () => store({ connectors: [] }))
    await waitFor(() => expect(sentOf('user_message')).toHaveLength(1))
    expect(switchChatConnector).toHaveBeenCalledWith(CONVERSATION, { connectorId: 'drive', on: false })
  })

  it('is no turn the server could be asked for before it has gone out', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    let store!: (state: { connectors: [] }) => void
    switchChatConnector.mockReturnValueOnce(new Promise((resolve) => (store = resolve)))
    void chooseConnector(CONVERSATION, 'drive', false)
    act(() => void result.current.sendMessage('Was liegt im Ordner?'))
    expect(socket().options.openTurns()).toEqual([])

    await act(async () => store({ connectors: [] }))
    await waitFor(() => expect(sentOf('user_message')).toHaveLength(1))
    const turnId = sentOf('user_message')[0]!.message_id as string
    deliver(retarget(answered.slice(0, 1), CONVERSATION, turnId))
    expect(socket().options.openTurns()).toEqual([expect.objectContaining({ turnId })])
  })

  it('goes out over the same connection when the person looks at another chat meanwhile', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    let store!: (state: { connectors: [] }) => void
    switchChatConnector.mockReturnValueOnce(new Promise((resolve) => (store = resolve)))
    void chooseConnector(CONVERSATION, 'drive', false)
    act(() => void result.current.sendMessage('Was liegt im Ordner?'))
    const first = socket()
    const other = conversationOf('00000000-0000-4000-8000-0000000000aa')
    act(() => useChatStore.setState(({ conversations }) => ({ conversations: [...conversations, other], currentConversation: other })))
    expect(first.close).not.toHaveBeenCalled()

    await act(async () => store({ connectors: [] }))
    await waitFor(() => expect(first.sent).toContainEqual(expect.objectContaining({ type: 'user_message', text: 'Was liegt im Ordner?' })))
  })

  it('does not go out when the switch could not be stored: the turn ends and the chat says why', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    switchChatConnector.mockRejectedValue(new Error('down'))
    await chooseConnector(CONVERSATION, 'drive', false)

    act(() => void result.current.sendMessage('Was liegt im Ordner?'))

    await waitFor(() => expect(useChatStore.getState().isStreaming).toBe(false))
    expect(messages().find((message) => message.errorData)).toMatchObject({
      errorData: { errorMessage: 'menu.turnHeld' },
    })
    expect(sentOf('user_message')).toEqual([])
  })
})

describe('a question', () => {
  it('states no source selection while the source list has not loaded, rather than selecting none', () => {
    layout.sources = { enabledDataSourceIds: [], availableDataSources: null }
    try {
      const { result } = open(conversationOf(CONVERSATION))
      act(() => void result.current.sendMessage('Wie lang darf der Fluchtweg sein?'))
      expect(sentOf('user_message')).toEqual([expect.objectContaining({ data_sources: null })])
    } finally {
      layout.sources = { enabledDataSourceIds: ['web_search'], availableDataSources: [] }
    }
  })

  it('goes out as a user_message whose id is the question, and again on every reopen until RUN_STARTED', () => {
    const { result } = open(conversationOf(CONVERSATION))

    act(() => void result.current.sendMessage('Wie lang darf der Fluchtweg sein?'))

    const question = messages().find((message) => message.messageType === 'user')!
    expect(sentOf('user_message')).toEqual([
      expect.objectContaining({ message_id: question.id, conversation_id: CONVERSATION, data_sources: ['web_search'] }),
    ])
    expect(useChatStore.getState()).toMatchObject({ isStreaming: true, isLoading: true })
    expect(socket().options.openTurns()).toEqual([])

    status('reconnecting')
    status('open')
    expect(sentOf('user_message')).toHaveLength(2)

    deliver(retarget(answered, CONVERSATION, question.id).slice(0, 1))
    expect(useChatStore.getState().isLoading).toBe(false)
    expect(socket().options.openTurns()).toEqual([{ turnId: question.id, lastSeq: 1 }])
    status('reconnecting')
    status('open')
    expect(sentOf('user_message')).toHaveLength(2)
  })

  it("sends the browser's PostHog session id with the turn, and leaves the key out while analytics is off", () => {
    const { result } = open(conversationOf(CONVERSATION))

    act(() => void result.current.sendMessage('Erste Frage'))
    expect(sentOf('user_message')[0]).not.toHaveProperty('posthog_session_id')

    posthogSessionId.mockReturnValueOnce('0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70')
    act(() => void result.current.sendMessage('Zweite Frage'))
    expect(sentOf('user_message')[1]).toMatchObject({ posthog_session_id: '0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70' })
  })

  it('carries the box drawn on the document open over the chat as the canvas question does, and nothing once it is gone', () => {
    const { result } = open(conversationOf(CONVERSATION))
    const withdraw = registerCanvasFocusProvider(() => ({
      documentId: 'doc-1',
      fileName: 'Grundriss.pdf',
      versionId: null,
      versionState: null,
      shelf: 'project',
      region: { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      replyInThread: false,
    }))

    act(() => void result.current.sendMessage('Wie breit ist die Tür hier?'))
    expect(sentOf('user_message')[0]).toMatchObject({
      focus_document_id: 'doc-1',
      focus_file_name: 'Grundriss.pdf',
      focus_region: focusRegionOf({ page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.4 }),
    })
    expect(sentOf('user_message')[0]).not.toHaveProperty('reply_in_thread')

    withdraw()
    deliver(retarget(answered, CONVERSATION, sentOf('user_message')[0]!.message_id as string).slice(0, 1))
    act(() => void result.current.sendMessage('Und allgemein?'))
    expect(sentOf('user_message')[1]).not.toHaveProperty('focus_region')
  })

  it("sends a frame asked about with one question, keeps it as that question's area, and the next question goes without it", () => {
    const { result } = open(conversationOf(CONVERSATION))
    holdAskFrame('doc-1', { region: { page: 1, x: 0.2, y: 0.2, w: 0.1, h: 0.1 }, drawnOn: 'v3' })
    const withdraw = registerCanvasFocusProvider(() => {
      const frame = askFrameOn('doc-1')
      return frame
        ? {
            documentId: 'doc-1',
            fileName: 'Grundriss.pdf',
            versionId: null,
            versionState: null,
            shelf: 'project',
            region: regionOf(frame),
            replyInThread: false,
          }
        : null
    })

    act(() => void result.current.sendMessage('Was ist hier?'))
    expect(sentOf('user_message')[0]).toMatchObject({
      focus_region: focusRegionOf({ page: 1, x: 0.2, y: 0.2, w: 0.1, h: 0.1 }),
    })
    const questionId = sentOf('user_message')[0]!.message_id as string
    expect(askFrameOn('doc-1')).toBeNull()
    expect(useAskedArea.getState().area).toEqual({
      documentId: 'doc-1',
      region: { page: 1, x: 0.2, y: 0.2, w: 0.1, h: 0.1 },
      drawnOn: 'v3',
      questionId,
      askedAt: expect.any(Date),
    })

    deliver(retarget(answered, CONVERSATION, questionId).slice(0, 1))
    expect(useAskedArea.getState().area?.questionId).toBe(questionId)
    act(() => void result.current.sendMessage('Und sonst?'))
    expect(sentOf('user_message')[1]).not.toHaveProperty('focus_region')
    expect(useAskedArea.getState().area).toBeNull()
    withdraw()
  })

  it('sends an element asked about with one question, keeps no area for it, and the next question goes without it', () => {
    const { result } = open(conversationOf(CONVERSATION))
    holdAskFrame('doc-1', { element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH', name: 'Tür T03', ifcClass: 'IfcDoor', storey: 'EG' } })
    const model = { documentId: 'doc-1', fileName: 'Haus.ifc', versionId: null, versionState: null, shelf: 'project' } as const
    const withdraw = registerCanvasFocusProvider(() => heldAskFocusOf(model))

    act(() => void result.current.sendMessage('Ist die breit genug?'))
    expect(sentOf('user_message')[0]).toMatchObject({
      focus_document_id: 'doc-1',
      focus_file_name: 'Haus.ifc',
      focus_region: null,
      focus_element: { global_id: '2O2Fr$t4X7Zf8NOew3FLOH', name: 'Tür T03', ifc_class: 'IfcDoor', storey: 'EG' },
    })
    expect(askFrameOn('doc-1')).toBeNull()
    expect(useAskedArea.getState().area).toBeNull()

    act(() => void result.current.sendMessage('Und sonst?'))
    expect(sentOf('user_message')[1]).not.toHaveProperty('focus_element')
    withdraw()
  })

  it('sends a passage asked about with one question, and the next question goes without it', () => {
    const { result } = open(conversationOf(CONVERSATION))
    holdAskFrame('doc-1', { passage: { text: 'Die Fluchtweglänge darf 40 m nicht überschreiten.' } })
    const notes = { documentId: 'doc-1', fileName: 'Brandschutz.md', versionId: null, versionState: null, shelf: 'project' } as const
    const withdraw = registerCanvasFocusProvider(() => heldAskFocusOf(notes))

    act(() => void result.current.sendMessage('Gilt das im Keller?'))
    expect(sentOf('user_message')[0]).toMatchObject({
      focus_file_name: 'Brandschutz.md',
      focus_region: null,
      focus_passage: { text: 'Die Fluchtweglänge darf 40 m nicht überschreiten.' },
    })
    expect(sentOf('user_message')[0]).not.toHaveProperty('focus_element')
    expect(askFrameOn('doc-1')).toBeNull()

    act(() => void result.current.sendMessage('Und sonst?'))
    expect(sentOf('user_message')[1]).not.toHaveProperty('focus_passage')
    withdraw()
  })

  it('asks a turn from a thread about its own region, and leaves a frame held for the composer where it is', () => {
    const { result } = open(conversationOf(CONVERSATION))
    const held = { page: 1, x: 0.2, y: 0.2, w: 0.1, h: 0.1 }
    holdAskFrame('doc-1', { region: held, drawnOn: null })
    const withdraw = registerCanvasFocusProvider(() => ({
      documentId: 'doc-1',
      fileName: 'Grundriss.pdf',
      versionId: null,
      versionState: null,
      shelf: 'project',
      region: held,
      replyInThread: false,
    }))
    const thread = {
      documentId: 'doc-1',
      fileName: 'Grundriss.pdf',
      versionId: null,
      versionState: null,
      shelf: 'project' as const,
      region: { page: 2, x: 0.5, y: 0.5, w: 0.1, h: 0.1, annotation_id: 'mark-1' },
      replyInThread: true,
    }

    act(() => void result.current.sendMessage('Was gilt hier?', { canvas: thread }))
    expect(sentOf('user_message')[0]).toMatchObject({
      focus_region: focusRegionOf(thread.region),
      reply_in_thread: true,
    })
    expect(regionOf(askFrameOn('doc-1'))).toEqual(held)
    expect(useAskedArea.getState().area).toBeNull()
    withdraw()
  })

  it('tells PostHog a turn started, by its shape alone', () => {
    const { result } = open(conversationOf(CONVERSATION))

    act(() => void result.current.sendMessage('Wie lang darf der Fluchtweg sein?', { reasoningEffort: 'xhigh' }))

    expect(capturePosthog).toHaveBeenCalledTimes(1)
    expect(capturePosthog).toHaveBeenCalledWith('chat_message_sent', {
      has_attachments: false,
      effort: 'xhigh',
      data_source_count: 1,
    })
    expect(JSON.stringify(vi.mocked(capturePosthog).mock.calls)).not.toContain('Fluchtweg')
  })

  it("does not make a file that is merely open in a peek the turn's focus", () => {
    const file = { id: 'doc-1', filename: 'Museum-Grundriss.pdf', displayName: null, fileSize: 1, contentType: 'application/pdf', status: 'completed', folderId: null, createdAt: '2026-01-01T00:00:00.000Z', errorMessage: null, summary: null, pageCount: null, chunkCount: null } as unknown as FileItem
    act(() => useFilePreviewStore.getState().open(file, 'peek'))
    const { result } = open(conversationOf(CONVERSATION))

    act(() => void result.current.sendMessage('Welche Absturzhöhe bei den Brüstungen?'))
    expect(sentOf('user_message')[0]).toMatchObject({ focus_file_name: null })

    act(() => useChatStore.setState({ composerSubject: { resourceId: 'doc-1', filename: 'Museum-Grundriss.pdf', shelf: 'project' } as never }))
    act(() => void result.current.sendMessage('Fass zusammen'))
    expect(sentOf('user_message')[1]).toMatchObject({ focus_file_name: 'Museum-Grundriss.pdf' })
  })

  it('names the plan beside the chat on a question with no focus, without making it the focus, and never beside a subject', () => {
    const withdraw = registerCanvasBeside({ documentId: 'doc-og', fileName: 'Grundriss_OG.pdf', stepBack: () => false })
    try {
      const { result } = open(conversationOf(CONVERSATION))

      act(() => void result.current.sendMessage('Und die Türen hier?'))
      expect(sentOf('user_message')[0]).toMatchObject({
        focus_document_id: null,
        focus_file_name: null,
        beside_document_id: 'doc-og',
        beside_file_name: 'Grundriss_OG.pdf',
      })

      act(() => useChatStore.setState({ composerSubject: { resourceId: 'doc-eg', filename: 'Grundriss_EG.pdf', shelf: 'project' } as never }))
      act(() => void result.current.sendMessage('Fass zusammen'))
      expect(sentOf('user_message')[1]).toMatchObject({ focus_document_id: 'doc-eg' })
      expect(sentOf('user_message')[1]).not.toHaveProperty('beside_document_id')
    } finally {
      withdraw()
    }
  })

  it('is followed rather than asked again when the server already has it', () => {
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))
    const id = messages()[0]!.id

    deliver([eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: id, seq: 0, ts: 1, value: { of: 'user_message', code: 'duplicate_turn' } })])

    expect(sentOf('attach')).toEqual([{ type: 'attach', conversation_id: CONVERSATION, turn_id: id, after_seq: 0 }])
  })
})

describe('folding', () => {
  const TURN = answered[0]!.turn_id

  it('holds answer deltas for the flush, and flushes at once for anything else', () => {
    vi.useFakeTimers()
    openTurn(answered)

    deliver(answered.filter((event) => event.seq <= 13))
    const answerId = useChatStore.getState().turns[TURN]!.messageId!
    const bubble = () => messages().find((message) => message.id === answerId)
    expect(bubble()?.content ?? '').toBe('')
    act(() => void vi.advanceTimersByTime(DELTA_FLUSH_MS))
    expect(bubble()!.content).not.toBe('')

    deliver(answered.filter((event) => event.seq === 14 || event.seq === 15))
    expect(bubble()!.cards?.[0]?.type).toBe('egress_diagram')
    expect(bubble()!.content).toBe(useChatStore.getState().turns[TURN]!.text)
  })

  it('attaches a gap from the last seq it folded, once', () => {
    openTurn(answered)

    deliver(answered.filter((event) => event.seq <= 3 || event.seq === 6 || event.seq === 7))

    expect(sentOf('attach')).toEqual([{ type: 'attach', conversation_id: CONVERSATION, turn_id: TURN, after_seq: 3 }])
  })

  it('keeps a finished turn attachable until its stages have landed', () => {
    openTurn(answered)

    deliver(answered.filter((event) => event.seq <= 20))
    expect(socket().options.openTurns()).toEqual([{ turnId: TURN, lastSeq: 20, settled: true }])

    deliver(answered.filter((event) => event.seq > 20))
    expect(socket().options.openTurns()).toEqual([])
  })
})

describe('reload mid-answer', () => {
  const TURN = answered[0]!.turn_id

  it('attaches the open question from its first event and rebuilds the answer from the replay', () => {
    const conversation = conversationOf(CONVERSATION, [questionOf(TURN)])
    useChatStore.setState({ conversations: [conversation], currentConversation: conversation })
    useChatStore.getState().restoreSessionState(conversation)
    renderHook(() => useWebSocketChat())
    expect(sentOf('attach')).toEqual([])

    status('open')

    expect(sentOf('attach')).toEqual([{ type: 'attach', conversation_id: CONVERSATION, turn_id: TURN, after_seq: 0 }])
    expect(useChatStore.getState()).toMatchObject({ isStreaming: true, resumableTurn: null })

    deliver(answered)
    const result = answered.find((event) => event.type === 'RUN_FINISHED')!
    expect(messages().at(-1)).toMatchObject({
      id: result.type === 'RUN_FINISHED' ? result.result.message_id : '',
      content: result.type === 'RUN_FINISHED' ? result.result.text : '',
    })
    expect(useChatStore.getState().isStreaming).toBe(false)
  })

  it('asks the server for the answer when the stream no longer holds the turn, and says so only when it has none', async () => {
    const conversation = conversationOf(CONVERSATION, [questionOf(TURN)])
    useChatStore.setState({ conversations: [conversation], currentConversation: conversation })
    useChatStore.getState().restoreSessionState(conversation)
    renderHook(() => useWebSocketChat())
    status('open')

    deliver([eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: TURN, seq: 0, ts: 1, value: { of: 'attach', code: 'turn_not_found' } })])

    expect(useChatStore.getState().isStreaming).toBe(false)
    await vi.waitFor(() =>
      expect(messages().at(-1)).toMatchObject({ messageType: 'error', errorData: { errorCode: 'agent.response_interrupted' } })
    )
  })
})

describe('switching conversations mid-turn', () => {
  const TURN = answered[0]!.turn_id

  const leave = () => {
    const b = conversationOf('conv-b')
    useChatStore.setState({ conversations: [useChatStore.getState().currentConversation!, b] })
    act(() => useChatStore.getState().selectConversation(b.id))
  }
  const left = () => useChatStore.getState().conversations.find((conversation) => conversation.id === CONVERSATION)!

  it('keeps the left conversation’s socket open, so its answer is whole on return without a replay', async () => {
    const { rerender } = openTurn(answered)
    deliver(answered.filter((event) => event.seq <= 9))
    const first = socket()

    leave()
    rerender()
    expect(first.close).not.toHaveBeenCalled()
    expect(socket().options.conversationId).toBe('conv-b')
    expect(useChatStore.getState()).toMatchObject({ isStreaming: false, unseenAnswers: {} })
    expect(answering(CONVERSATION)).toBe(true)

    act(() => {
      for (const event of answered.filter((event) => event.seq > 9)) first.options.onEvent(event)
    })
    expect(answering(CONVERSATION)).toBe(false)
    expect(useChatStore.getState().unseenAnswers).toEqual({ [CONVERSATION]: 'answered' })
    const answer = left().messages.find((message) => message.messageType === 'agent_response')!
    expect(answer.content.length).toBeGreaterThan(0)
    expect(answer.isStreaming).toBeFalsy()
    expect(useChatStore.getState().currentConversation!.messages).toEqual([])
    await vi.waitFor(() => expect(client.createMessage).toHaveBeenCalledWith(CONVERSATION, expect.objectContaining({ role: 'assistant' })))
    expect(client.createMessage).not.toHaveBeenCalledWith('conv-b', expect.anything())

    act(() => useChatStore.getState().selectConversation(CONVERSATION))
    rerender()
    expect(useChatStore.getState()).toMatchObject({ unseenAnswers: {}, isStreaming: false })
    expect(messages()).toContain(answer)
  })

  it('opens a socket again for a turn still running when the chat page is mounted anew', () => {
    const { unmount } = openTurn(answered)
    deliver(answered.filter((event) => event.seq <= 9))
    leave()
    unmount()
    for (const each of sockets) expect(each.close).toHaveBeenCalled()

    const count = sockets.length
    renderHook(() => useWebSocketChat())
    const reopened = sockets.slice(count).find((each) => each.options.conversationId === CONVERSATION)!
    expect(reopened.options.openTurns()).toEqual([{ turnId: TURN, lastSeq: 9 }])
  })

  it('stops the turn of a conversation that is deleted while it answers in the background', async () => {
    const { rerender } = openTurn(answered)
    deliver(answered.filter((event) => event.seq <= 9))
    const first = socket()
    leave()
    rerender()

    await act(async () => {
      await useChatStore.getState().deleteConversation(CONVERSATION)
    })
    expect(useChatStore.getState().hasAnyBusySession()).toBe(false)
    expect(first.sent).toContainEqual(expect.objectContaining({ type: 'cancel_turn', turn_id: TURN }))
    expect(first.close).toHaveBeenCalled()
  })

  describe('when a socket gives up', () => {
    const ANSWER_ID = answered[0]!.type === 'RUN_STARTED' ? answered[0]!.message_id : ''
    const STORED = 'Die ganze Antwort, wie der Server sie gespeichert hat.'
    const serverRow = (id: string, role: 'user' | 'assistant', content: string) => ({
      id,
      conversationId: CONVERSATION,
      role,
      content,
      metadata: { messageType: role === 'user' ? 'user' : 'agent_response' },
      createdAt: '2026-09-25T09:01:00.000Z',
    })
    const giveUp = (given: ReturnType<typeof socket>) =>
      act(() => {
        given.open = false
        given.options.onStatus?.('failed')
      })

    afterEach(() => {
      client.listMessages.mockReset()
      client.listMessages.mockResolvedValue([])
    })

    it('settles a left conversation’s turn from the server, in place of a spinner nobody ends', async () => {
      client.listMessages.mockImplementation(async (conversationId: string) =>
        conversationId === CONVERSATION ? [serverRow(TURN, 'user', 'Frage'), serverRow(ANSWER_ID, 'assistant', STORED)] : []
      )
      const { rerender } = openTurn(answered)
      deliver(answered.filter((event) => event.seq <= 15))
      const first = socket()
      leave()
      rerender()

      giveUp(first)

      await vi.waitFor(() => expect(useChatStore.getState().turns[TURN]).toBeUndefined())
      expect(left().messages.find((message) => message.id === ANSWER_ID)?.content).toBe(STORED)
      expect(answering(CONVERSATION)).toBe(false)
      expect(useChatStore.getState().currentConversation!.messages).toEqual([])
      expect(first.close).toHaveBeenCalled()
    })

    it('dials again when the reader comes back to a conversation whose turn the server could not settle', async () => {
      client.listMessages.mockRejectedValue(new Error('offline'))
      const { rerender } = openTurn(answered)
      deliver(answered.filter((event) => event.seq <= 15))
      const first = socket()
      leave()
      rerender()

      giveUp(first)
      await act(async () => {})
      expect(useChatStore.getState().turns[TURN]?.phase).toBe('running')
      const dials = first.connect.mock.calls.length

      act(() => useChatStore.getState().selectConversation(CONVERSATION))
      rerender()

      expect(first.connect.mock.calls.length).toBe(dials + 1)
    })

    it('dials once more for a conversation the reader leaves after its socket gave up on screen', async () => {
      const { rerender } = openTurn(answered)
      deliver(answered.filter((event) => event.seq <= 15))
      const first = socket()
      giveUp(first)
      await vi.waitFor(() =>
        expect(messages().some((message) => message.errorData?.errorCode === 'connection.failed')).toBe(true)
      )
      const dials = first.connect.mock.calls.length

      leave()
      rerender()

      expect(first.connect.mock.calls.length).toBe(dials + 1)
      expect(first.close).not.toHaveBeenCalled()
    })
  })

  it('leaves the open chat’s connection card alone when a left conversation’s socket opens', async () => {
    const { rerender } = openTurn(answered)
    deliver(answered.filter((event) => event.seq <= 9))
    const first = socket()
    leave()
    rerender()
    status('failed')
    const card = () => messages().find((message) => message.errorData?.errorCode === 'connection.failed')
    await vi.waitFor(() => expect(card()).toBeDefined())

    act(() => {
      first.open = true
      first.options.onStatus?.('open')
    })
    expect(card()).toBeDefined()

    status('open')
    expect(card()).toBeUndefined()
  })

  it('puts the card for a refused question in the chat it was asked in, not the one on screen', async () => {
    const { result, rerender } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Wie lang darf der Fluchtweg sein?'))
    const id = messages()[0]!.id
    const first = socket()
    leave()
    rerender()

    act(() =>
      first.options.onEvent(
        eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: id, seq: 0, ts: 1, value: { of: 'user_message', code: 'invalid_message' } })
      )
    )

    await vi.waitFor(() =>
      expect(left().messages.at(-1)).toMatchObject({ errorData: { errorCode: 'agent.response_failed' } })
    )
    expect(useChatStore.getState().currentConversation!.messages).toEqual([])
    expect(useChatStore.getState().unseenAnswers).toEqual({ [CONVERSATION]: 'failed' })
  })
})

describe('Stop', () => {
  const cancelled = wireEvents('turn-cancelled.jsonl')
  const TURN = cancelled[0]!.turn_id
  const CANCELLED_CONVERSATION = cancelled[0]!.conversation_id

  it('sends cancel_turn and keeps the partial answer that was drawn, marked stopped', () => {
    vi.useFakeTimers()
    openTurn(cancelled)
    deliver(cancelled.filter((event) => event.seq <= 4))
    act(() => void vi.advanceTimersByTime(DELTA_FLUSH_MS))
    const drawn = messages().find((message) => message.messageType === 'agent_response')!.content
    expect(drawn).not.toBe('')

    act(() => useChatStore.getState().stopStreaming())

    expect(sentOf('cancel_turn')).toEqual([
      {
        type: 'cancel_turn',
        conversation_id: CANCELLED_CONVERSATION,
        turn_id: TURN,
        shown: { seq: 4, chars: Array.from(drawn).length },
      },
    ])
    expect(useChatStore.getState().isStreaming).toBe(false)
    expect(messages().find((message) => message.messageType === 'agent_response')).toMatchObject({
      content: drawn.trim(),
      stopped: true,
    })

    deliver(cancelled.filter((event) => event.seq === 5))
    const answer = messages().find((message) => message.messageType === 'agent_response')!
    expect(answer).toMatchObject({ stopped: true, content: drawn.trim() })
    vi.useRealTimers()
  })

  it('adds nothing that was not drawn at the press', () => {
    openTurn(cancelled)
    deliver(cancelled.filter((event) => event.seq <= 4))

    act(() => useChatStore.getState().stopStreaming())
    deliver(cancelled.filter((event) => event.seq === 5))

    expect(sentOf('cancel_turn')).toHaveLength(1)
    expect(sentOf('cancel_turn')[0]).toMatchObject({ shown: { chars: 0 } })
    expect(messages().some((message) => message.messageType === 'agent_response')).toBe(false)
    expect(useChatStore.getState().turns[TURN]).toMatchObject({ outcome: 'cancelled', text: '' })
  })

  it('keeps the stopped answer when the server answers the Stop with turn_not_found', async () => {
    vi.useFakeTimers()
    openTurn(cancelled)
    deliver(cancelled.filter((event) => event.seq <= 4))
    act(() => void vi.advanceTimersByTime(DELTA_FLUSH_MS))
    const answer = messages().find((message) => message.messageType === 'agent_response')!
    const drawn = answer.content
    act(() => useChatStore.getState().stopStreaming())
    vi.useRealTimers()

    deliver([
      eventOf({
        v: 2,
        type: 'CUSTOM',
        name: 'rejected',
        conversation_id: CANCELLED_CONVERSATION,
        turn_id: TURN,
        seq: 0,
        ts: 1,
        value: { of: 'cancel_turn', code: 'turn_not_found' },
      }),
    ])

    await vi.waitFor(() =>
      expect(client.cutStoppedAnswer).toHaveBeenCalledWith(CANCELLED_CONVERSATION, answer.id, { turnId: TURN, shown: drawn })
    )
    expect(useChatStore.getState().turns[TURN]).toBeUndefined()
    expect(messages().find((message) => message.id === answer.id)).toMatchObject({ stopped: true, content: drawn.trim() })
  })
})

describe('a question the turn ended on (awaiting_input)', () => {
  const REPLY = 'bf1b3b18-bf98-573b-8e22-6db79bf4f639'
  const QUESTION = {
    interaction_id: 'int-1',
    input: 'choice',
    text: 'Welches Modell?',
    options: [
      { id: '1', label: 'Castle.ifc' },
      { id: '2', label: 'Institute.ifc' },
    ],
    placeholder: null,
    expires_at: 0,
  }
  const ended = [
    eventOf(frameOf(1, { type: 'RUN_STARTED', message_id: 'answer-1' })),
    eventOf(
      frameOf(2, {
        type: 'RUN_FINISHED',
        outcome: 'awaiting_input',
        result: { message_id: 'answer-1', text: QUESTION.text, pending_interaction: QUESTION },
      })
    ),
  ]
  const storedPrompt: ChatMessage = {
    id: 'answer-1',
    role: 'assistant',
    content: QUESTION.text,
    timestamp: new Date('2026-09-25T09:00:01.000Z'),
    messageType: 'prompt',
    promptId: 'int-1',
    promptInputType: 'choice',
    promptOptions: QUESTION.options,
    isPromptResponded: false,
  }

  it('stays open as one prompt in the answer’s place, and leaves the composer to the next question', () => {
    const { result } = openTurn(ended)
    deliver(ended)

    expect(messages().filter((message) => message.messageType === 'prompt')).toEqual([
      expect.objectContaining({ id: 'answer-1', promptId: 'int-1', isPromptResponded: false }),
    ])
    expect(messages().some((message) => message.messageType === 'agent_response')).toBe(false)
    expect(result.current.pendingInteraction).toBeNull()
    expect(answering('conv_1')).toBe(false)
  })

  it('answers the stored question after a reload for its stored turn, and runs the reply as a turn', () => {
    const { result } = open(conversationOf('conv_1', [questionOf('turn-1'), storedPrompt]))

    act(() => result.current.respondToInteraction('2'))

    expect(sentOf('interaction_response')).toEqual([
      {
        type: 'interaction_response',
        conversation_id: 'conv_1',
        turn_id: 'answer-1',
        interaction_id: 'int-1',
        answer: { option_id: '2' },
      },
    ])
    expect(messages().at(-1)).toMatchObject({ isPromptResponded: true, promptResponse: '2' })
    expect(useChatStore.getState().turns[REPLY]?.phase).toBe('running')
  })

  const thread = (prompt: ChatMessage) => conversationOf('conv_1', [questionOf('turn-1'), prompt])
  const answeredPrompt: ChatMessage = { ...storedPrompt, isPromptResponded: true, promptResponse: '2' }
  const ofReply = (seq: number, raw: Record<string, unknown>) => eventOf(frameOf(seq, raw, REPLY))
  const replying = [
    ofReply(1, { type: 'RUN_STARTED', message_id: 'answer-2' }),
    ofReply(2, { type: 'STEP_STARTED', step: { kind: 'tool', id: 's1', tool: 'search', status: 'ok' } }),
  ]
  const liveSteps = () => messages().find(({ id }) => id === 'answer-1')?.thinkingSteps?.map((step) => step.id)
  const stored = (id: string, messageType: string, content: string, metadata = {}) => ({
    id,
    conversationId: 'conv_1',
    role: messageType === 'user' ? 'user' : 'assistant',
    content,
    metadata: { messageType, ...metadata },
    createdAt: '2026-09-25T09:01:00.000Z',
  })

  it('streams the reply’s steps, card and text live under the question it answers, as in a first turn', () => {
    const { result } = open(thread(storedPrompt))
    act(() => result.current.respondToInteraction('2'))
    expect(useChatStore.getState()).toMatchObject({ currentUserMessageId: REPLY, isStreaming: true })
    expect(useChatStore.getState().currentTurnStartedAt).not.toBeNull()

    deliver(replying)
    expect(liveSteps()).toEqual(['s1'])

    const card = { type: 'operation_proposal', title: 'Move walls', operation: 'cad-change', input: {}, proposal_id: '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11' }
    deliver([ofReply(3, { type: 'CUSTOM', name: 'card', value: { index: 0, key: 'p', card } })])
    expect(messages().at(-1)).toMatchObject({ id: 'answer-2', isStreaming: true, content: '', cards: [{ type: 'operation_proposal' }] })
    expect(answering('conv_1')).toBe(true)
  })

  it('follows a reply still running after a reload, and in a second tab that saw the question answered', () => {
    open(thread(answeredPrompt))
    act(() => useChatStore.getState().restoreSessionState(useChatStore.getState().currentConversation!))

    expect(sentOf('attach')).toEqual([{ type: 'attach', conversation_id: 'conv_1', turn_id: REPLY, after_seq: 0 }])
    expect(useChatStore.getState().currentUserMessageId).toBe(REPLY)

    deliver(replying)
    expect(liveSteps()).toEqual(['s1'])
  })

  it('sends the answer again when the connection drops before the server took it up, and attaches to nothing', () => {
    const { result } = open(thread(storedPrompt))
    act(() => result.current.respondToInteraction('2'))
    expect(socket().options.openTurns()).toEqual([])

    status('connecting')
    status('open')
    expect(sentOf('interaction_response')).toHaveLength(2)

    deliver(replying)
    expect(socket().options.openTurns()).toEqual([{ turnId: REPLY, lastSeq: 2 }])
  })

  it('says when the answer to a reply is lost, although the thread holds an earlier answer', async () => {
    client.listMessages.mockResolvedValue([
      stored('turn-0', 'user', 'Frühere Frage'),
      stored('answer-0', 'agent_response', 'Frühere Antwort'),
      stored('turn-1', 'user', 'Frage'),
      stored('answer-1', 'prompt', QUESTION.text, { prompt: { promptId: 'int-1' } }),
    ])
    const earlier: ChatMessage = { ...storedPrompt, id: 'answer-0', messageType: 'agent_response', promptId: undefined }
    const { result } = open(conversationOf('conv_1', [questionOf('turn-0'), earlier, questionOf('turn-1'), storedPrompt]))
    act(() => result.current.respondToInteraction('2'))
    deliver([...replying, ofReply(3, { type: 'TEXT_MESSAGE_START', message_id: 'answer-2' }), ofReply(4, { type: 'TEXT_MESSAGE_CONTENT', message_id: 'answer-2', delta: 'Halber Satz ' })])

    deliver([eventOf(frameOf(0, { type: 'CUSTOM', name: 'rejected', value: { of: 'attach', code: 'turn_not_found' } }, REPLY))])

    await vi.waitFor(() => expect(messages().at(-1)).toMatchObject({ errorData: { errorCode: 'agent.response_interrupted' } }))
    expect(messages().find((message) => message.id === 'answer-2')).toMatchObject({ failed: true })
    client.listMessages.mockResolvedValue([])
  })

  it('ends the reply with an error when the server refuses the answer', () => {
    const { result } = open(thread(storedPrompt))
    act(() => result.current.respondToInteraction('2'))
    deliver([eventOf(frameOf(0, { type: 'CUSTOM', name: 'rejected', value: { of: 'interaction_response', code: 'invalid_message' } }, 'answer-1'))])

    expect(answering('conv_1')).toBe(false)
    expect(messages().at(-1)).toMatchObject({ messageType: 'error' })
  })

  it('draws the steps of the reply on the question it answers, as they arrive', () => {
    const { result } = open(conversationOf('conv_1', [questionOf('turn-1'), storedPrompt]))
    act(() => result.current.respondToInteraction('2'))
    const reply = 'bf1b3b18-bf98-573b-8e22-6db79bf4f639'

    deliver([
      eventOf({ ...frameOf(1, { type: 'RUN_STARTED', message_id: 'answer-2' }), turn_id: reply }),
      eventOf({ ...frameOf(2, { type: 'STEP_STARTED', step: { kind: 'tool', id: 's1', tool: 'search', status: 'ok' } }), turn_id: reply }),
    ])

    expect(messages().find(({ id }) => id === 'answer-1')?.thinkingSteps).toEqual([expect.objectContaining({ id: 's1' })])
    expect(messages().find(({ id }) => id === 'turn-1')?.thinkingSteps).toBeUndefined()
  })

  it('a turn that waits for a decision ends on an approval, and the decision starts the turn that goes on', () => {
    const CALL = { ...QUESTION, input: 'text', text: 'Files: Share file', options: [], proposal_id: 'prop-1' }
    const paused = [
      ended[0]!,
      eventOf(frameOf(2, { type: 'RUN_FINISHED', outcome: 'awaiting_input', result: { message_id: 'answer-1', text: CALL.text, pending_interaction: CALL } })),
    ]
    const { result } = openTurn(paused)
    deliver(paused)
    expect(messages().at(-1)).toMatchObject({ id: 'answer-1', messageType: 'prompt', content: CALL.text, promptProposalId: 'prop-1' })

    act(() => void result.current.respondToInteraction('Einmal erlaubt', { turnId: 'answer-1', interactionId: 'int-1', input: 'text' }))

    expect(sentOf('interaction_response')).toEqual([
      expect.objectContaining({ turn_id: 'answer-1', interaction_id: 'int-1', answer: { text: 'Einmal erlaubt' } }),
    ])
    expect(messages().filter((message) => message.role === 'user')).toHaveLength(1)
    expect(messages().at(-1)).toMatchObject({ id: 'answer-1', isPromptResponded: true, promptResponse: 'Einmal erlaubt' })
  })
})

describe('the socket', () => {
  it('asks for a reload when the server speaks a newer wire (4426)', () => {
    open(conversationOf(CONVERSATION))
    status('outdated')
    expect(messages().at(-1)).toMatchObject({ errorData: { errorCode: 'connection.client_outdated' } })
  })

  it('reconnects on auth_expired and sends the refused question again', () => {
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))
    const id = messages()[0]!.id

    deliver([eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: id, seq: 0, ts: 1, value: { of: 'user_message', code: 'auth_expired' } })])
    expect(socket().close).toHaveBeenCalled()
    expect(socket().connect).toHaveBeenCalledTimes(2)

    status('open')
    expect(sentOf('user_message').map((message) => message.message_id)).toEqual([id, id])
  })

  it('ends a failed turn with its banner once the server has no answer for it', async () => {
    const failed = wireEvents('turn-error.jsonl')
    const TURN = failed[0]!.turn_id
    openTurn(failed)

    deliver(failed)

    expect(useChatStore.getState().turns[TURN]).toBeUndefined()
    await vi.waitFor(() =>
      expect(messages().at(-1)).toMatchObject({ messageType: 'error', errorData: { errorCode: 'agent.workflow_error' } })
    )
  })
})

describe('nothing waits on silence', () => {
  const TURN = answered[0]!.turn_id
  const rejection = (turnId: string, of: string, code: string) =>
    eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: turnId, seq: 0, ts: 1, value: { of, code } })
  const lastError = () => messages().filter((message) => message.messageType === 'error').at(-1)

  it('ends a question the server never answers with an error the reader can retry, not a spinner', async () => {
    vi.useFakeTimers()
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Wie lang darf der Fluchtweg sein?'))
    expect(useChatStore.getState().isLoading).toBe(true)

    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(socket().reconnect).toHaveBeenCalledOnce()
    status('reconnecting')
    status('open')
    expect(sentOf('user_message')).toHaveLength(2)

    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(useChatStore.getState()).toMatchObject({ isLoading: false, isStreaming: false })
    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'agent.no_response' } }))

    status('reconnecting')
    status('open')
    expect(sentOf('user_message')).toHaveLength(2)
  })

  it('reopens nothing for a question the server acknowledged', () => {
    vi.useFakeTimers()
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))
    const id = messages()[0]!.id
    deliver(retarget(answered, CONVERSATION, id).slice(0, 1))

    act(() => void vi.advanceTimersByTime(10 * ACK_TIMEOUT_MS))

    expect(socket().reconnect).not.toHaveBeenCalled()
    expect(useChatStore.getState().isStreaming).toBe(true)
    expect(lastError()).toBeUndefined()
  })

  it('takes any answer as a sign the socket works: a refusal restarts the deadline', () => {
    vi.useFakeTimers()
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))
    const id = messages()[0]!.id

    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS - 1))
    deliver([rejection(id, 'user_message', 'auth_expired')])
    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS - 1))

    expect(socket().reconnect).not.toHaveBeenCalled()
  })

  it('opens a new socket for a question asked after the last one gave up', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    status('failed')
    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'connection.failed' } }))
    const connects = socket().connect.mock.calls.length

    act(() => void result.current.sendMessage('Noch einmal'))

    expect(socket().connect.mock.calls.length).toBe(connects + 1)
  })

  it('asks the first question of a new chat, and does not attach it instead', () => {
    useChatStore.setState({ conversations: [], currentConversation: null })
    const { result, rerender } = renderHook(() => useWebSocketChat())

    act(() => void result.current.sendMessage('Was weißt du über die OIB 2?'))
    rerender()
    const question = messages().find((message) => message.messageType === 'user')!

    expect(sockets).toHaveLength(1)
    expect(socket().close).not.toHaveBeenCalled()
    status('open')
    expect(sentOf('user_message')).toEqual([expect.objectContaining({ message_id: question.id })])
    expect(sentOf('attach')).toEqual([])
  })

  it('does not ask a question again that was stopped before the server acknowledged it', () => {
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))

    act(() => useChatStore.getState().stopStreaming())
    status('reconnecting')
    status('open')

    expect(sentOf('user_message')).toHaveLength(1)
    expect(sentOf('cancel_turn')).toHaveLength(1)
  })

  it('ends a running turn found silent on two sockets in a row, and asks the server first', async () => {
    openTurn(answered)
    deliver(answered.filter((event) => event.seq <= 3))

    act(() => socket().options.onSilent?.([TURN]))
    deliver(answered.filter((event) => event.seq === 4))
    act(() => socket().options.onSilent?.([TURN]))
    expect(useChatStore.getState().isStreaming).toBe(true)

    act(() => socket().options.onSilent?.([TURN]))
    expect(useChatStore.getState().isStreaming).toBe(false)
    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'agent.response_interrupted' } }))
  })

  it('ends a turn whose resume the server refused as invalid, like one it no longer holds', async () => {
    const conversation = conversationOf(CONVERSATION, [questionOf(TURN)])
    useChatStore.setState({ conversations: [conversation], currentConversation: conversation })
    useChatStore.getState().restoreSessionState(conversation)
    renderHook(() => useWebSocketChat())
    status('open')

    deliver([rejection(TURN, 'attach', 'invalid_message')])

    expect(useChatStore.getState().isStreaming).toBe(false)
    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'agent.response_interrupted' } }))
  })

  it('says the server is incompatible, not the network, and ends the turn that was waiting', async () => {
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))

    status('incompatible')

    expect(messages().some((message) => message.errorData?.errorCode === 'connection.server_incompatible')).toBe(true)
    expect(messages().some((message) => message.errorData?.errorCode === 'connection.failed')).toBe(false)
    expect(useChatStore.getState().isStreaming).toBe(false)
  })
})

describe('steering the running turn', () => {
  const steered = wireEvents('turn-steered.jsonl')
  const STEERED_CONVERSATION = steered[0]!.conversation_id
  const TURN = steered[0]!.turn_id
  const started = steered.filter((event) => event.seq === 1)
  const custom = (seq: number, name: string, value: Record<string, unknown>) =>
    eventOf(frameOf(seq, { type: 'CUSTOM', name, value }, TURN)) as WireEvent
  const finished = (seq: number, outcome = 'answered') =>
    ({ ...eventOf(frameOf(seq, { type: 'RUN_FINISHED', outcome, result: { message_id: 'a', text: 'Fertig.' } }, TURN)), conversation_id: STEERED_CONVERSATION }) as WireEvent
  const inConversation = (event: WireEvent) => ({ ...event, conversation_id: STEERED_CONVERSATION }) as WireEvent

  const steering = () => {
    const hook = openTurn(steered)
    socket().offers.add('steer')
    status('open')
    deliver(started)
    return hook
  }

  it('sends a note for the running turn when the server reads notes, and says so', () => {
    const { result } = steering()
    expect(result.current.canSteer).toBe(true)

    let taken = false
    act(() => void (taken = result.current.steer({ text: 'nicht die Tür, die Treppe' })))

    expect(taken).toBe(true)
    expect(sentOf('steer')).toEqual([
      expect.objectContaining({ conversation_id: STEERED_CONVERSATION, turn_id: TURN, text: 'nicht die Tür, die Treppe' }),
    ])
    expect(sentOf('user_message')).toHaveLength(0)
  })

  it('offers nothing to a server that reads no notes: the text stays with the reader', () => {
    const { result } = openTurn(steered)
    deliver(started)

    expect(result.current.canSteer).toBe(false)
    let taken = true
    act(() => void (taken = result.current.steer({ text: 'die Treppe' })))
    expect(taken).toBe(false)
    expect(sentOf('steer')).toEqual([])
  })

  it('asks a note the turn never read as the next question, once the turn has ended', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'und das Podest?' }))
    const [note] = sentOf('steer')
    deliver([inConversation(custom(2, 'steer_received', { steer_id: note!.steer_id, text: 'und das Podest?' })), finished(3)])
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(sentOf('user_message').at(-1)).toMatchObject({ text: 'und das Podest?' })
    vi.useRealTimers()
  })

  describe('when another chat is open by the time the turn ends', () => {
    const leaveUnread = async (request: { text: string; onLeftover?: (leftover: string) => void }) => {
      const { result } = steering()
      const own = socket()
      act(() => void result.current.steer(request))
      const elsewhere = conversationOf('s_elsewhere')
      act(() => {
        useChatStore.setState((state) => ({ conversations: [...state.conversations, elsewhere], currentConversation: elsewhere }))
      })
      act(() => own.options.onEvent(finished(2)))
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
      const asked = (own.sent as unknown as Record<string, unknown>[]).filter((message) => message.type === 'user_message')
      return { asked, stored: (id: string) => useChatStore.getState().conversations.find((c) => c.id === id)!.messages }
    }
    afterEach(() => vi.useRealTimers())

    it('an unread note is asked in the chat it was written in', async () => {
      vi.useFakeTimers()
      const { asked, stored } = await leaveUnread({ text: 'und das Podest?' })

      expect(stored('s_elsewhere')).toEqual([])
      expect(stored(STEERED_CONVERSATION).map((message) => message.content)).toContain('und das Podest?')
      expect(asked).toEqual([expect.objectContaining({ conversation_id: STEERED_CONVERSATION, text: 'und das Podest?' })])
      expect(useChatStore.getState()).toMatchObject({ currentConversation: { id: 's_elsewhere' }, isLoading: false })
    })

    it('a note from a plan is asked there too, never through the plan’s way into the open chat', async () => {
      vi.useFakeTimers()
      const intoOpenChat = vi.fn()
      const { asked } = await leaveUnread({ text: 'und diese Wand?', onLeftover: intoOpenChat })

      expect(intoOpenChat).not.toHaveBeenCalled()
      expect(asked).toEqual([expect.objectContaining({ conversation_id: STEERED_CONVERSATION, text: 'und diese Wand?' })])
    })
  })

  it('asks nothing again for a note the turn read', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    const [note] = sentOf('steer')
    deliver([
      inConversation(custom(2, 'steer_received', { steer_id: note!.steer_id, text: 'die Treppe' })),
      inConversation(custom(3, 'steer_applied', { steer_id: note!.steer_id, round: 2 })),
      finished(4),
    ])
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(sentOf('user_message')).toHaveLength(0)
    const view = useChatStore.getState().turns[TURN]!
    expect(view.steers?.[String(note!.steer_id)]).toEqual({ text: 'die Treppe', round: 2 })
    vi.useRealTimers()
  })

  it('shows a note as sent at once, and asks two unread ones together as one question', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    act(() => void result.current.steer({ text: 'das Podest' }))
    expect(Object.values(useChatStore.getState().turns[TURN]!.steers ?? {})).toEqual([{ text: 'die Treppe' }, { text: 'das Podest' }])
    deliver([finished(2)])
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(sentOf('user_message').map((message) => message.text)).toEqual(['die Treppe\n\ndas Podest'])
    expect(askedFromNotes.has(String(sentOf('user_message')[0]!.message_id))).toBe(true)
    vi.useRealTimers()
  })

  it.each(['cancelled', 'awaiting_input'])('puts an unread note back into the message box, before the draft, when the turn ends %s', async (outcome) => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    useChatStore.getState().setComposerDraft(STEERED_CONVERSATION, 'und noch etwas')
    deliver([finished(2, outcome)])
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(sentOf('user_message')).toHaveLength(0)
    expect(useChatStore.getState().composerDrafts[STEERED_CONVERSATION]).toBe('die Treppe\n\nund noch etwas')
    expect(useChatStore.getState().composerPrefill).toMatchObject({ replace: true, returnedTo: STEERED_CONVERSATION })
    vi.useRealTimers()
  })

  it('puts it back when the person presses Stop, before the server has answered', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    act(() => useChatStore.getState().stopStreaming())
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(useChatStore.getState().composerDrafts[STEERED_CONVERSATION]).toBe('die Treppe')
    vi.useRealTimers()
  })

  it('puts it back when the turn fails or is lost', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    act(() => useChatStore.getState().dropTurn(TURN))
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

    expect(useChatStore.getState().composerDrafts[STEERED_CONVERSATION]).toBe('die Treppe')
    vi.useRealTimers()
  })

  it('takes a note while the connection is away, and sends it again until the server has it', () => {
    const { result } = steering()
    status('connecting')
    expect(result.current.canSteer).toBe(true)
    act(() => void result.current.steer({ text: 'die Treppe' }))
    const before = sentOf('steer').length
    status('open')
    expect(sentOf('steer')).toHaveLength(before + 1)
    const { steer_id } = sentOf('steer').at(-1)!
    deliver([inConversation(custom(2, 'steer_received', { steer_id, text: 'die Treppe' }))])
    status('open')
    expect(sentOf('steer')).toHaveLength(before + 1)
  })

  describe('taking a note back', () => {
    const waiting = (offers: string[] = ['withdraw_steer']) => {
      const { result } = openTurn(steered)
      for (const offer of ['steer', ...offers]) socket().offers.add(offer)
      status('open')
      deliver(started)
      act(() => void result.current.steer({ text: 'Klasse 4' }))
      const steer_id = sentOf('steer')[0]!.steer_id as string
      deliver([inConversation(custom(2, 'steer_received', { steer_id, text: 'Klasse 4' }))])
      return { result, steer_id }
    }
    const view = () => useChatStore.getState().turns[TURN]!
    const box = () => useChatStore.getState().getComposerDraft(STEERED_CONVERSATION)

    it('puts it into the message box once the server has let go of it, and never asks it', async () => {
      vi.useFakeTimers()
      const { result, steer_id } = waiting()
      act(() => useChatStore.getState().setComposerDraft(STEERED_CONVERSATION, 'und das Podest'))
      act(() => result.current.withdrawNote!(steer_id))
      act(() => result.current.withdrawNote!(steer_id))

      expect(sentOf('withdraw_steer')).toEqual([{ type: 'withdraw_steer', conversation_id: STEERED_CONVERSATION, turn_id: TURN, steer_id }])
      expect(view().steers).toEqual({ [steer_id]: { text: 'Klasse 4', withdrawing: true } })
      expect(box()).toBe('und das Podest')

      deliver([inConversation(custom(3, 'steer_withdrawn', { steer_id }))])
      expect(view()).toMatchObject({ steers: {}, steps: {}, stepOrder: [] })
      expect(box()).toMatch(/^Klasse 4\s+und das Podest$/)
      expect(useChatStore.getState().composerPrefill).toMatchObject({ byPress: true })

      deliver([finished(4)])
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
      expect(sentOf('user_message')).toHaveLength(0)
    })

    it('leaves it read when the answer was faster, and the box as it was', () => {
      const { result, steer_id } = waiting()
      act(() => result.current.withdrawNote!(steer_id))
      deliver([
        inConversation(eventOf({ ...frameOf(0, { type: 'CUSTOM', name: 'rejected', value: { of: 'withdraw_steer', code: 'steer_read' } }, TURN) })),
        inConversation(custom(3, 'steer_applied', { steer_id, round: 2 })),
      ])

      expect(view().phase).toBe('running')
      expect(view().steers).toEqual({ [steer_id]: { text: 'Klasse 4', round: 2 } })
      expect(box()).toBe('')
    })

    it('gives it back instead of asking it when the answer ends before the server has said so', async () => {
      vi.useFakeTimers()
      const { result, steer_id } = waiting()
      act(() => result.current.withdrawNote!(steer_id))
      deliver([finished(3)])
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))

      expect(sentOf('user_message')).toHaveLength(0)
      expect(box()).toBe('Klasse 4')
    })

    it('asks again for it after a lost connection, and does not send the note again', () => {
      const { result } = waiting()
      act(() => void result.current.steer({ text: 'Klasse 5' }))
      const unsure = sentOf('steer').at(-1)!.steer_id as string
      status('connecting')
      act(() => result.current.withdrawNote!(unsure))
      const before = { steer: sentOf('steer').length, back: sentOf('withdraw_steer').length }
      status('open')

      expect(sentOf('steer')).toHaveLength(before.steer)
      expect(sentOf('withdraw_steer').slice(before.back)).toEqual([expect.objectContaining({ steer_id: unsure })])
    })

    it('is offered only by a server that can, and only to the one who asked', () => {
      expect(waiting([]).result.current.withdrawNote).toBeUndefined()

      const { result } = waiting()
      expect(result.current.withdrawNote).toBeDefined()
      act(() => {
        const open = useChatStore.getState().currentConversation!
        useChatStore.setState({
          currentConversation: { ...open, messages: open.messages.map((m) => (m.id === TURN ? { ...m, authorUserId: 'colleague' } : m)) },
        })
      })
      expect(result.current.withdrawNote).toBeUndefined()
    })
  })

  it('keeps a note longer than the server takes for the next question', () => {
    const { result } = steering()
    act(() => void result.current.steer({ text: 'x'.repeat(2_001) }))
    expect(sentOf('steer')).toHaveLength(0)
    expect(Object.values(useChatStore.getState().turns[TURN]!.steers ?? {})[0]).toMatchObject({ later: true })
  })

  it('keeps the turn running when the server refuses a note, and asks the note once the turn ends', async () => {
    vi.useFakeTimers()
    const { result } = steering()
    act(() => void result.current.steer({ text: 'die Treppe' }))
    deliver([inConversation(eventOf({ ...frameOf(0, { type: 'CUSTOM', name: 'rejected', value: { of: 'steer', code: 'steer_limit' } }, TURN) }))])
    expect(useChatStore.getState().turns[TURN]?.phase).toBe('running')
    expect(Object.values(useChatStore.getState().turns[TURN]!.steers ?? {})).toEqual([{ text: 'die Treppe', later: true }])

    deliver([finished(2)])
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
    expect(sentOf('user_message').at(-1)).toMatchObject({ text: 'die Treppe' })
    vi.useRealTimers()
  })
})

describe('a phone away: locked, offline, or a network that gave up', () => {
  const TURN = answered[0]!.turn_id
  const ANSWER_ID = answered[0]!.type === 'RUN_STARTED' ? answered[0]!.message_id : ''
  const halfway = answered.filter((event) => event.seq <= 15)
  const answerRow = () => messages().find((message) => message.id === ANSWER_ID)
  const lastError = () => messages().filter((message) => message.messageType === 'error').at(-1)
  const notFound = () =>
    eventOf({ v: 2, type: 'CUSTOM', name: 'rejected', conversation_id: CONVERSATION, turn_id: TURN, seq: 0, ts: 1, value: { of: 'attach', code: 'turn_not_found' } })
  const serverRow = (id: string, role: 'user' | 'assistant', content: string) => ({
    id,
    conversationId: CONVERSATION,
    role,
    content,
    metadata: { messageType: role === 'user' ? 'user' : 'agent_response' },
    createdAt: '2026-09-25T09:01:00.000Z',
  })
  const setVisibility = (state: DocumentVisibilityState) =>
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })

  afterEach(() => {
    setVisibility('visible')
    client.listMessages.mockResolvedValue([])
  })

  it('keeps a running turn and its words when the socket gives up on the network, and attaches it again', async () => {
    openTurn(answered)
    deliver(halfway)
    const shown = answerRow()?.content
    expect(shown).toBeTruthy()

    status('failed')
    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'connection.failed' } }))

    expect(useChatStore.getState().turns[TURN]?.phase).toBe('running')
    expect(answerRow()?.content).toBe(shown)
    expect(client.listMessages).not.toHaveBeenCalled()
    expect(socket().options.openTurns()).toEqual([{ turnId: TURN, lastSeq: 15 }])

    status('open')
    deliver(answered.filter((event) => event.seq > 15))
    expect(useChatStore.getState().turns[TURN]?.phase).not.toBe('running')
    expect(messages().some((message) => message.errorData?.errorCode === 'agent.response_interrupted')).toBe(false)
  })

  it('keeps the words on screen while the server is asked, and puts the stored answer in their row', async () => {
    client.listMessages.mockResolvedValue([
      serverRow(TURN, 'user', 'Wie lang darf der Fluchtweg sein?'),
      serverRow(ANSWER_ID, 'assistant', 'Die ganze Antwort, wie der Server sie gespeichert hat.'),
    ])
    openTurn(answered)
    deliver(halfway)
    const at = messages().findIndex((message) => message.id === ANSWER_ID)

    deliver([notFound()])
    expect(answerRow()?.content).toBeTruthy()

    await vi.waitFor(() => expect(answerRow()?.content).toBe('Die ganze Antwort, wie der Server sie gespeichert hat.'))
    expect(messages().findIndex((message) => message.id === ANSWER_ID)).toBe(at)
    expect(useChatStore.getState().turns[TURN]).toBeUndefined()
    expect(lastError()).toBeUndefined()
  })

  it('says the answer is lost only when the server confirms it has none, and keeps what was read, dimmed', async () => {
    client.listMessages.mockResolvedValue([])
    openTurn(answered)
    deliver(halfway)
    const shown = answerRow()?.content

    deliver([notFound()])

    await vi.waitFor(() => expect(lastError()).toMatchObject({ errorData: { errorCode: 'agent.response_interrupted' } }))
    expect(answerRow()).toMatchObject({ content: shown, failed: true })
    expect(answerRow()?.isStreaming).toBeUndefined()
  })

  it('counts no missed acknowledgement while the page is hidden', () => {
    vi.useFakeTimers()
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))

    setVisibility('hidden')
    act(() => void vi.advanceTimersByTime(4 * ACK_TIMEOUT_MS))

    expect(socket().reconnect).not.toHaveBeenCalled()
    expect(useChatStore.getState().isLoading).toBe(true)
    expect(lastError()).toBeUndefined()
  })

  it('counts no missed acknowledgement for a deadline that slept through a freeze', () => {
    vi.useFakeTimers()
    const { result } = open(conversationOf(CONVERSATION))
    act(() => void result.current.sendMessage('Frage'))

    vi.setSystemTime(Date.now() + 10 * 60_000)
    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS))

    expect(socket().reconnect).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(socket().reconnect).toHaveBeenCalledOnce()
  })

  it('says once, in the status dock, that the connection is down while offline, until a socket opens', () => {
    openTurn(answered)
    deliver(halfway)

    status('offline')
    status('offline')

    const lostCards = () => messages().filter((message) => message.errorData?.errorCode === 'connection.lost')
    expect(lostCards()).toHaveLength(1)
    expect(useChatStore.getState().turns[TURN]?.phase).toBe('running')

    status('open')
    expect(lostCards()).toHaveLength(0)
  })
})

describe('a socket that is reconnecting', () => {
  const TURN = answered[0]!.turn_id
  const halfway = answered.filter((event) => event.seq <= 15)
  const restoring = () => renderHook(() => useConnectionRestoring(CONVERSATION)).result
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

  beforeEach(() => vi.useFakeTimers())

  it('says so once it has lasted more than a moment while a turn runs, and stops saying it when the socket is open', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()

    status('reconnecting')
    wait(RESTORING_NOTE_AFTER_MS - 1)
    expect(line.current).toBe(false)
    status('connecting')
    status('reconnecting')
    wait(1)
    expect(line.current).toBe(true)
    expect(messages().filter((message) => message.messageType === 'error')).toEqual([])
    expect(useChatStore.getState().turns[TURN]?.phase).toBe('running')

    status('connecting')
    expect(line.current).toBe(true)
    status('open')
    expect(line.current).toBe(false)
  })

  it('says nothing for a drop the first attempt mends', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()

    status('reconnecting')
    wait(RESTORING_NOTE_AFTER_MS - 1)
    status('connecting')
    status('open')
    wait(RESTORING_NOTE_AFTER_MS)
    expect(line.current).toBe(false)
  })

  it('says nothing for a hidden tab, and leaves offline and a spent ladder to the connection-lost line', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()

    for (const away of ['suspended', 'offline', 'failed'] as const) {
      status('reconnecting')
      wait(RESTORING_NOTE_AFTER_MS)
      expect(line.current).toBe(true)
      status(away)
      expect(line.current).toBe(false)
      wait(RESTORING_NOTE_AFTER_MS)
      expect(line.current).toBe(false)
    }
  })

  it('says so when the first dial after the page came back hangs: connecting counts, with no reconnecting before it', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()

    status('suspended')
    status('connecting')
    wait(RESTORING_NOTE_AFTER_MS - 1)
    expect(line.current).toBe(false)
    wait(1)
    expect(line.current).toBe(true)
    status('reconnecting')
    status('connecting')
    expect(line.current).toBe(true)
    status('open')
    expect(line.current).toBe(false)
  })

  it('says nothing for a first connect that opens within the moment, with a turn to resume or without', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()

    status('connecting')
    wait(RESTORING_NOTE_AFTER_MS - 1)
    status('open')
    wait(RESTORING_NOTE_AFTER_MS)
    expect(line.current).toBe(false)
  })

  it('says nothing while nobody waits on the socket, and says it for a question asked meanwhile', () => {
    open(conversationOf(CONVERSATION))
    const line = restoring()
    status('reconnecting')
    wait(RESTORING_NOTE_AFTER_MS)
    expect(line.current).toBe(false)

    act(() => useChatStore.getState().beginTurn(CONVERSATION, TURN))
    expect(line.current).toBe(true)
    status('closed')
  })

  it('stops saying it when the conversation’s socket is closed', () => {
    openTurn(answered)
    deliver(halfway)
    const line = restoring()
    status('reconnecting')
    wait(RESTORING_NOTE_AFTER_MS)
    expect(line.current).toBe(true)
    status('closed')
    expect(line.current).toBe(false)
  })
})

describe('the agent’s viewer actions', () => {
  const recorded = wireEvents('turn-viewer-action.jsonl')
  const VIEWER_CONVERSATION = recorded[0]!.conversation_id
  const finishedAt = recorded.findIndex((event) => event.type === 'RUN_FINISHED')
  const run = vi.fn(async (_call: ViewerActionCall) => ({ outcome: 'shown' as const, where: 'beside' as const, undo: () => true }))

  beforeEach(() => {
    resetViewerActions()
    run.mockClear()
    setViewerActionsAuto(true)
    registerViewerActionRunner({ hasRoom: () => true, run })
  })
  afterEach(() => resetViewerActions())

  const ask = () => {
    const { result } = open(conversationOf(VIEWER_CONVERSATION))
    act(() => void result.current.sendMessage('Wo steht die Fluchtwegbreite?'))
    return sentOf('user_message')[0]!.message_id as string
  }
  const settle = () => act(async () => void (await Promise.resolve()))

  it('declares the viewer tool with the question while the viewer has room beside the chat', () => {
    ask()
    expect(sentOf('user_message')[0]).toMatchObject({ client_tools: ['show_in_viewer'] })
  })

  it('declares nothing without room: a phone is never offered the tool', () => {
    noteViewerRoom(false)
    ask()
    expect(sentOf('user_message')[0]).not.toHaveProperty('client_tools')
  })

  it('holds the actions while the turn runs and moves one place once the answer is there', async () => {
    const turnId = ask()
    const turn = retarget(recorded, VIEWER_CONVERSATION, turnId)

    deliver(turn.slice(0, finishedAt))
    await settle()
    expect(run).not.toHaveBeenCalled()

    deliver(turn.slice(finishedAt))
    deliver(turn)
    await settle()
    expect(run.mock.calls.map(([call]) => call.tool_call_name)).toEqual(['highlight_passage'])
  })

  it('offers the place instead of opening it when the answer lands while another chat is open (KAN-111)', async () => {
    const turnId = ask()
    const turn = retarget(recorded, VIEWER_CONVERSATION, turnId)

    deliver(turn.slice(0, finishedAt))
    useChatStore.setState({ currentConversation: conversationOf('another-chat') })
    deliver(turn.slice(finishedAt))
    await settle()

    expect(run).not.toHaveBeenCalled()
    expect(Object.values(useViewerActionStore.getState().entries)).toContainEqual(
      expect.objectContaining({ status: 'offered', reason: 'elsewhere' })
    )
  })

  it('drops what the turn held when it fails', async () => {
    const turnId = ask()
    const turn = retarget(recorded, VIEWER_CONVERSATION, turnId)
    const failure = { ...turn[finishedAt]!, type: 'RUN_ERROR', code: 'internal', message: 'boom' } as unknown as WireEvent

    deliver([...turn.slice(0, finishedAt), failure])
    await settle()

    expect(run).not.toHaveBeenCalled()
    expect(Object.keys(useViewerActionStore.getState().entries)).toEqual([])
  })

  it('runs nothing of a turn it did not ask: a reload’s attach, a spectator’s view', async () => {
    openTurn(recorded)
    deliver(recorded)
    await settle()

    expect(run).not.toHaveBeenCalled()
  })
})

describe('a message to people (the ruled send) stands at once, and goes again when the server refuses it', () => {
  const fresh = (): Conversation => ({ ...conversationOf('ruled'), title: '' })
  const answer = (): { resolve: (response: Response) => Promise<void> } => {
    let reply: ((response: Response) => void) | null = null
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (reply = resolve))))
    return {
      resolve: async (response) => {
        await vi.waitFor(() => expect(reply).not.toBeNull())
        reply!(response)
      },
    }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('the message and its provisional title are in the store before the server answers', async () => {
    const server = answer()
    const { result } = open(fresh())
    let sent!: Promise<unknown>
    act(() => {
      sent = result.current.sendMessage('Bitte prüfen\nzweite Zeile', { awaitingHuman: true }) as Promise<unknown>
    })

    expect(messages().map((m) => m.content)).toEqual(['Bitte prüfen\nzweite Zeile'])
    expect(useChatStore.getState().currentConversation).toMatchObject({ title: 'Bitte prüfen', titleProvisional: true })

    const id = messages()[0]!.id
    await act(async () => {
      await server.resolve(new Response(JSON.stringify({ id, addressees: { agent: false, users: ['u2'] } }), { status: 201 }))
      await sent
    })
    expect(messages()[0]!.addressees).toEqual({ agent: false, users: ['u2'] })
  })

  it.each([
    ['connected', 'open'],
    ['reconnecting', 'connecting'],
  ] as const)('a message only to people reaches the agent as context of its own chat, also when another is open and its own is %s', async (_case, link) => {
    const server = answer()
    const { result } = open(fresh())
    let sent!: Promise<unknown>
    act(() => {
      sent = result.current.sendMessage('Bitte prüfen', { awaitingHuman: true }) as Promise<unknown>
    })
    const id = messages()[0]!.id
    status(link)
    const elsewhere = conversationOf('s_elsewhere')
    act(() => {
      useChatStore.setState((state) => ({ conversations: [...state.conversations, elsewhere], currentConversation: elsewhere }))
    })

    await act(async () => {
      await server.resolve(new Response(JSON.stringify({ id, addressees: { agent: false, users: ['u2'] } }), { status: 201 }))
      await sent
    })
    act(() => useChatStore.setState((state) => ({ conversations: [...state.conversations] })))
    const stillOwned = sockets.filter((each) => vi.mocked(each.close).mock.calls.length === 0)
    act(() => {
      for (const each of stillOwned) {
        each.open = true
        each.options.onStatus?.('open')
      }
    })

    const context = sockets.flatMap((each) => each.sent as unknown as Record<string, unknown>[]).filter((message) => message.message_id === id)
    expect(context).toEqual([expect.objectContaining({ conversation_id: 'ruled', text: 'Bitte prüfen' })])
  })

  it('the message is marked unsent until the server takes it; a message only to people settles the title at once', async () => {
    const server = answer()
    const { result } = open(fresh())
    let sent!: Promise<unknown>
    act(() => {
      sent = result.current.sendMessage('Bitte prüfen', { awaitingHuman: true }) as Promise<unknown>
    })
    expect(messages()[0]!.unsent).toBe(true)

    await act(async () => {
      await server.resolve(new Response(JSON.stringify({ id: messages()[0]!.id, addressees: { agent: false, users: ['u2'] } }), { status: 201 }))
      await sent
    })

    expect(messages()[0]!.unsent).toBeUndefined()
    expect(useChatStore.getState().currentConversation).toMatchObject({ title: 'Bitte prüfen' })
    expect(useChatStore.getState().currentConversation!.titleProvisional).toBeUndefined()
  })

  it('a refused send takes back only its own change: a name or a lock that came meanwhile stays', async () => {
    const server = answer()
    const { result } = open(fresh())
    let sent!: Promise<unknown>
    act(() => {
      sent = result.current.sendMessage('Bitte prüfen', { awaitingHuman: true }) as Promise<unknown>
    })
    act(() => {
      const named = { ...useChatStore.getState().currentConversation!, title: 'Prüfauftrag', titleProvisional: undefined }
      useChatStore.setState({ currentConversation: named, conversations: [named] })
    })

    await act(async () => {
      await server.resolve(new Response(JSON.stringify({ error: 'nope' }), { status: 403 }))
      await sent
    })

    expect(useChatStore.getState().currentConversation).toMatchObject({ title: 'Prüfauftrag', messages: [] })
  })

  it('a refused send takes the message and the title back, so the chat is unsent again', async () => {
    const server = answer()
    const { result } = open(fresh())
    let sent!: Promise<unknown>
    act(() => {
      sent = result.current.sendMessage('Bitte prüfen', { awaitingHuman: true }) as Promise<unknown>
    })
    expect(messages()).toHaveLength(1)

    await act(async () => {
      await server.resolve(new Response(JSON.stringify({ error: 'nope' }), { status: 403 }))
      expect(await sent).toMatchObject({ ok: false })
    })

    const conversation = useChatStore.getState().currentConversation!
    expect(conversation.messages).toEqual([])
    expect(conversation.title).toBe('')
    expect(conversation.titleProvisional).toBeUndefined()
    expect(useChatStore.getState().conversations[0]).toMatchObject({ messages: [], title: '' })
  })
})
