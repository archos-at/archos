import { act, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import type { ComposerPrefill, ComposerSubject } from '@/features/chat/types'
import { InputArea } from './InputArea'
import { resetThreadSharing } from '@/shared/collaboration/thread-sharing'
import { useWebSocketChat, useIsCurrentSessionBusy } from '@/features/chat'
import { useFileUpload, useFileDragDrop } from '@/features/documents'
import { AGENT_CANDIDATE, ANNA_CANDIDATE, MARKUS_CANDIDATE } from './input-area.fixtures'

const mockSendMessage = vi.fn()
const mockRespondToInteraction = vi.fn()
const mockNoteSendIntent = vi.fn()

let mockConversationMessages: unknown[] | undefined = []
let mockCurrentSessionId: string | null = 'session-1'
let mockComposerPrefill: ComposerPrefill | null = null
let mockDraftsStarted = 0
let mockComposerSubject: ComposerSubject | null = null
const mockSetComposerSubject = vi.fn((next: ComposerSubject | null) => {
  mockComposerSubject = next
})
let mockDrafts: Record<string, string> = {}
let mockIsStreaming = false
const mockStopStreaming = vi.fn()
const mockStartNewSessionDraft = vi.fn()

const mockSaveDataSourcesToConversation = vi.fn()
const mockReplaceComposerText = vi.fn()

const mockEnsureConversationExists = vi.fn(async () => {})

function mockChatState() {
  return {
    currentConversation: mockCurrentSessionId
      ? { id: mockCurrentSessionId, messages: mockConversationMessages }
      : null,
    conversations: mockCurrentSessionId
      ? [{ id: mockCurrentSessionId, messages: mockConversationMessages ?? [] }]
      : [],
    saveDataSourcesToConversation: mockSaveDataSourcesToConversation,
    isStreaming: mockIsStreaming,
    stopStreaming: mockStopStreaming,
    ensureSession: vi.fn(() => {
      if (!mockCurrentSessionId) mockCurrentSessionId = 'session-new'
      return mockCurrentSessionId
    }),
    _ensureConversationExists: mockEnsureConversationExists,
    startNewSessionDraft: mockStartNewSessionDraft,
    setRespondToInteractionFn: vi.fn(),
    setChatSendFn: vi.fn(),
    filesToAttach: [],
    attachFiles: vi.fn(),
    composerPrefill: mockComposerPrefill,
    draftsStarted: mockDraftsStarted,
    consumeComposerPrefill: vi.fn(() => {
      const value = mockComposerPrefill
      mockComposerPrefill = null
    mockDraftsStarted = 0
      return value
    }),
    replaceComposerText: mockReplaceComposerText,
    composerSubject: mockComposerSubject,
    setComposerSubject: mockSetComposerSubject,
    composerDrafts: mockDrafts,
    getComposerDraft: (id: string) => mockDrafts[id] ?? '',
    setComposerDraft: (id: string, text: string) => {
      if (text === '') {
        delete mockDrafts[id]
        return
      }
      mockDrafts[id] = text
    },
    clearComposerDraft: (id: string) => {
      delete mockDrafts[id]
    },
  }
}

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

vi.mock('@/features/chat', () => ({
  useWebSocketChat: vi.fn(() => ({
    sendMessage: mockSendMessage,
    isStreaming: false,
    isLoading: false,
    respondToInteraction: mockRespondToInteraction,
    noteSendIntent: mockNoteSendIntent,
    pendingInteraction: null,
  })),
  useIsCurrentSessionBusy: vi.fn(() => false),
}))
vi.mock('@/features/chat/store', () => ({
  useChatStore: Object.assign(
    vi.fn((selector: (s: ReturnType<typeof mockChatState>) => unknown) => selector(mockChatState())),
    { getState: () => mockChatState() },
  ),
}))

const mockSetDataSourcePanelTab = vi.fn()

const mockSetDataSourcesPanelTab = vi.fn()
const mockApplySourcePreset = vi.fn()
let mockActiveSourcePreset: string | null = null
let mockAvailableDataSources: Array<{ id: string; name?: string }> = [
  { id: 'source-1', name: 'Quelle eins' },
  { id: 'source-2', name: 'Quelle zwei' },
]
let mockEnabledDataSourceIds: string[] = ['source-1', 'source-2']

const mockToggleDataSource = vi.fn()
const mockSetEnabledDataSources = vi.fn()
const mockFetchDataSources = vi.fn()

const mockLayoutState = () => ({
  setDataSourcesPanelTab: mockSetDataSourcesPanelTab,
  setDataSourcePanelTab: mockSetDataSourcePanelTab,
  enabledDataSourceIds: mockEnabledDataSourceIds,
  knowledgeLayerAvailable: true,
  availableDataSources: mockAvailableDataSources,
  activeSourcePreset: mockActiveSourcePreset,
  applySourcePreset: mockApplySourcePreset,
  toggleDataSource: mockToggleDataSource,
  setEnabledDataSources: mockSetEnabledDataSources,
  fetchDataSources: mockFetchDataSources,
  sourceCatalog: { phase: 'ready' as const },
})

type MockLayoutState = ReturnType<typeof mockLayoutState>

vi.mock('../store', () => ({
  useLayoutStore: Object.assign(
    vi.fn((selector?: (s: MockLayoutState) => unknown) => {
      const state = mockLayoutState()
      return selector ? selector(state) : state
    }),
    { getState: () => mockLayoutState() }
  ),
}))

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ idToken: 'test-token', authRequired: true }),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const mockUploadFiles = vi.fn()

const mockDeleteFile = vi.fn()
const mockRetryFile = vi.fn()

vi.mock('@/features/documents', () => ({
  UploadAnywayButton: () => null,
  useFileUpload: vi.fn(() => ({
    uploadFiles: mockUploadFiles,
    sessionFiles: [],
    deleteFile: mockDeleteFile,
    retryFile: mockRetryFile,
    isUploading: false,
    error: null,
    clearError: vi.fn(),
  })),
  useFileDragDrop: vi.fn(() => ({
    isDragging: false,
    isUnsupportedDrag: false,
    refusal: null,
    dragHandlers: {
      onDragEnter: vi.fn(),
      onDragLeave: vi.fn(),
      onDragOver: vi.fn(),
      onDrop: vi.fn(),
    },
  })),
}))

let mockMentionData: unknown = {
  candidates: [AGENT_CANDIDATE, ANNA_CANDIDATE, MARKUS_CANDIDATE],
  canInvite: true,
}
let mockMentionsLoading = false
const mockRestartMentionCandidates = vi.fn()

let mockAwaitingPending: Array<{ id: string }> = []

vi.mock('@/features/collaboration/hooks/use-sharing', () => ({
  useMentionCandidates: vi.fn((conversationId: string | null, enabled: boolean) => {
    const answering = enabled && conversationId !== null
    return {
      data: answering ? mockMentionData : null,
      loading: answering ? mockMentionsLoading : false,
      restart: mockRestartMentionCandidates,
    }
  }),
  useAwaitingState: vi.fn((_conversationId: string | null, enabled: boolean) => ({
    awaiting: enabled ? { pending: mockAwaitingPending, awaitingMe: false } : null,
    refresh: vi.fn(),
    release: vi.fn(),
  })),
}))

describe('InputArea', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockConversationMessages = []
    mockCurrentSessionId = 'session-1'
    mockComposerPrefill = null
    mockComposerSubject = null
    mockDrafts = {}
    mockActiveSourcePreset = null
    mockIsStreaming = false
    mockAvailableDataSources = [
      { id: 'source-1', name: 'Quelle eins' },
      { id: 'source-2', name: 'Quelle zwei' },
    ]
    mockEnabledDataSourceIds = ['source-1', 'source-2']
    mockMentionData = {
      candidates: [AGENT_CANDIDATE, ANNA_CANDIDATE, MARKUS_CANDIDATE],
      canInvite: true,
    }
    mockMentionsLoading = false
    mockRestartMentionCandidates.mockClear()
    mockAwaitingPending = []
    resetThreadSharing()
    vi.mocked(useFileDragDrop).mockReturnValue({
      isDragging: false,
      isUnsupportedDrag: false,
      refusal: null,
      dragHandlers: {
        onDragEnter: vi.fn(),
        onDragLeave: vi.fn(),
        onDragOver: vi.fn(),
        onDrop: vi.fn(),
      },
    })
    vi.mocked(useFileUpload).mockReturnValue({
      uploadFiles: mockUploadFiles,
      deleteFile: mockDeleteFile,
      retryFile: mockRetryFile,
      sessionFiles: [],
      isUploading: false,
      error: null,
      clearError: vi.fn(),
    } as unknown as ReturnType<typeof useFileUpload>)
    mockSendMessage.mockReset()
    vi.mocked(useIsCurrentSessionBusy).mockReturnValue(false)
    vi.mocked(useWebSocketChat).mockReturnValue({
      sendMessage: mockSendMessage,
      isStreaming: false,
      isLoading: false,
      respondToInteraction: mockRespondToInteraction,
      noteSendIntent: mockNoteSendIntent,
      pendingInteraction: null,
    } as unknown as ReturnType<typeof useWebSocketChat>)
  })

  describe('a new chat', () => {
    const pointer = (fine: boolean) =>
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: fine && query === '(pointer: fine)', media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)

    test.each([
      ['takes the cursor with a mouse', true],
      ['leaves the phone keyboard down', false],
    ])('%s', (_name, fine) => {
      const media = pointer(fine)
      const { rerender } = render(<InputArea isAuthenticated={true} connectionMode="websocket" />)
      const input = screen.getByRole('textbox')
      expect(input).not.toHaveFocus()

      mockDraftsStarted += 1
      rerender(<InputArea isAuthenticated={true} connectionMode="websocket" placeholder="Neu" />)

      if (fine) expect(input).toHaveFocus()
      else expect(input).not.toHaveFocus()
      media.mockRestore()
    })
  })

  describe('per-session composer drafts', () => {
    test('shows each session its own draft when switching sessions', () => {
      mockDrafts = { 'session-1': 'draft one', 'session-2': 'draft two' }

      const { rerender } = render(
        <InputArea isAuthenticated={true} connectionMode="sse" placeholder="a" />
      )
      expect(screen.getByRole('textbox')).toHaveValue('draft one')

      mockCurrentSessionId = 'session-2'
      rerender(<InputArea isAuthenticated={true} connectionMode="sse" placeholder="b" />)

      expect(screen.getByRole('textbox')).toHaveValue('draft two')
    })

    test('clears the session draft on a successful send', async () => {
      const user = userEvent.setup()
      render(<InputArea isAuthenticated={true} connectionMode="sse" />)

      await user.type(screen.getByRole('textbox'), 'send me')
      expect(mockDrafts['session-1']).toBe('send me')

      await user.click(screen.getByRole('button', { name: /send message/i }))

      expect(mockSendMessage).toHaveBeenCalledWith('send me')
      expect('session-1' in mockDrafts).toBe(false)
      expect(screen.getByRole('textbox')).toHaveValue('')
    })

    test('retains the session draft (and text) when a send fails', async () => {
      const user = userEvent.setup()
      mockSendMessage.mockImplementationOnce(() => {
        throw new Error('network down')
      })
      render(<InputArea isAuthenticated={true} connectionMode="sse" />)

      await user.type(screen.getByRole('textbox'), 'do not lose me')
      await user.click(screen.getByRole('button', { name: /send message/i }))

      expect(mockDrafts['session-1']).toBe('do not lose me')
      expect(screen.getByRole('textbox')).toHaveValue('do not lose me')
    })

    test('the next question, typed while the first is on its way, survives the send and a failure', async () => {
      const user = userEvent.setup()
      for (const outcome of [true, false]) {
        mockDrafts = {}
        let settle: (ok: boolean) => void = () => {}
        mockSendMessage.mockImplementationOnce(() => new Promise<boolean>((resolve) => (settle = resolve)))
        const { unmount } = render(<InputArea isAuthenticated={true} connectionMode="sse" />)
        const field = screen.getByRole('textbox')
        await user.type(field, 'first')
        await user.click(screen.getByRole('button', { name: /send message/i }))
        await user.type(field, 'second')
        await act(async () => settle(outcome))
        const left = outcome ? 'second' : 'first\n\nsecond'
        expect(field).toHaveValue(left)
        expect(mockDrafts['session-1']).toBe(left)
        unmount()
      }
    })

    test.each([
      ['the first fails, then the second arrives', [0, 1]],
      ['the second arrives, then the first fails', [1, 0]],
    ])('a sent question never comes back as unsent: %s', async (_order, order) => {
      const user = userEvent.setup()
      const settle: Array<(ok: boolean) => void> = []
      mockSendMessage.mockImplementation(() => new Promise<boolean>((resolve) => settle.push(resolve)))
      render(<InputArea isAuthenticated={true} connectionMode="sse" />)
      const field = screen.getByRole('textbox')
      for (const question of ['first', 'second']) {
        await user.type(field, question)
        await user.click(screen.getByRole('button', { name: /send message/i }))
      }
      for (const sent of order) await act(async () => settle[sent](sent === 1))
      expect(field).toHaveValue('first')
      expect(mockDrafts['session-1']).toBe('first')
    })

    test('nothing is sent into the chat that was open last while the address still names another', async () => {
      const user = userEvent.setup()
      const { rerender } = render(<InputArea isAuthenticated={true} connectionMode="sse" addressSettled={false} />)
      await user.type(screen.getByRole('textbox'), 'too early{Enter}')
      expect(mockSendMessage).not.toHaveBeenCalled()
      expect(screen.getByRole('textbox')).toHaveValue('too early')
      expect(mockDrafts).toEqual({})
      rerender(<InputArea isAuthenticated={true} connectionMode="sse" />)
      await user.click(screen.getByRole('button', { name: /send message/i }))
      expect(mockSendMessage).toHaveBeenCalledWith('too early')
    })

    test('a prefill does not clobber an existing non-empty draft, and offers to take its place', () => {
      mockDrafts = { 'session-1': 'my own in-progress text' }
      mockComposerPrefill = { text: 'chip suggestion' }

      render(<InputArea isAuthenticated={true} connectionMode="sse" />)

      expect(screen.getByRole('textbox')).toHaveValue('my own in-progress text')
      expect(mockDrafts['session-1']).toBe('my own in-progress text')
      expect(mockComposerPrefill).toBeNull()
      expect(toast).toHaveBeenCalledOnce()
      const [, { description, action }] = vi.mocked(toast).mock.calls[0] as unknown as [
        string,
        { description: string; action: { onClick: () => void } },
      ]
      expect(description).toContain('chip suggestion')
      action.onClick()
      expect(mockReplaceComposerText).toHaveBeenCalledWith('chip suggestion', undefined)
    })

    test('a prefill that is already the draft says nothing', () => {
      mockDrafts = { 'session-1': 'the same question' }
      mockComposerPrefill = { text: 'the same question' }

      render(<InputArea isAuthenticated={true} connectionMode="sse" />)

      expect(mockComposerPrefill).toBeNull()
      expect(toast).not.toHaveBeenCalled()
    })

    test('a replacing prefill, which the person confirmed, takes the place of the draft and is not sent', () => {
      mockDrafts = { 'session-1': 'my own in-progress text' }
      mockComposerPrefill = { text: 'Was bedeutet das für das 1. OG?', replace: true }

      render(<InputArea isAuthenticated={true} connectionMode="sse" />)

      expect(screen.getByRole('textbox')).toHaveValue('Was bedeutet das für das 1. OG?')
      expect(mockDrafts['session-1']).toBe('Was bedeutet das für das 1. OG?')
      expect(mockSendMessage).not.toHaveBeenCalled()
    })
  })
})
