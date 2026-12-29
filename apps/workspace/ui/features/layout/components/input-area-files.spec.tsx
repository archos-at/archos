import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import type { ComposerPrefill, ComposerSubject } from '@/features/chat/types'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { InputArea } from './InputArea'
import { ChatDropZone } from './chat-drop-zone'
import { resetThreadSharing } from '@/shared/collaboration/thread-sharing'
import { useWebSocketChat, useIsCurrentSessionBusy } from '@/features/chat'
import { useFileUpload, useFileDragDrop } from '@/features/documents'
import { PRODUCT_NAME } from '@/lib/brand'
import { AGENT_CANDIDATE, ANNA_CANDIDATE, MARKUS_CANDIDATE } from './input-area.fixtures'

const mockSendMessage = vi.fn()
const mockRespondToInteraction = vi.fn()
const mockNoteSendIntent = vi.fn()

let mockConversationMessages: unknown[] | undefined = []
let mockCurrentSessionId: string | null = 'session-1'
let mockComposerPrefill: ComposerPrefill | null = null
let mockComposerSubject: ComposerSubject | null = null
const mockSetComposerSubject = vi.fn((next: ComposerSubject | null) => {
  mockComposerSubject = next
})
let mockDrafts: Record<string, string> = {}
let mockMentions: Record<string, DraftMention[]> = {}
let mockIsStreaming = false
const mockStopStreaming = vi.fn()
const mockStartNewSessionDraft = vi.fn()

const mockEnsureConversationExists = vi.fn(async () => {})

function mockChatState() {
  return {
    currentConversation: mockCurrentSessionId
      ? { id: mockCurrentSessionId, messages: mockConversationMessages }
      : null,
    conversations: mockCurrentSessionId
      ? [{ id: mockCurrentSessionId, messages: mockConversationMessages ?? [] }]
      : [],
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
    consumeComposerPrefill: vi.fn(() => {
      const value = mockComposerPrefill
      mockComposerPrefill = null
      return value
    }),
    composerSubject: mockComposerSubject,
    setComposerSubject: mockSetComposerSubject,
    composerDrafts: mockDrafts,
    composerMentions: mockMentions,
    setComposerMentions: (id: string, mentions: DraftMention[]) => {
      mockMentions = { ...mockMentions, [id]: mentions }
    },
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
      delete mockMentions[id]
    },
  }
}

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

let mockAvailableDataSources: Array<{ id: string; name?: string }> = [
  { id: 'source-1', name: 'Quelle eins' },
  { id: 'source-2', name: 'Quelle zwei' },
]
let mockEnabledDataSourceIds: string[] = ['source-1', 'source-2']

const mockSetEnabledDataSources = vi.fn()
const mockFetchDataSources = vi.fn()

let mockKnowledgeLayerAvailable = true
let mockSourceCatalog: { phase: 'loading' | 'ready' } = { phase: 'ready' }

const mockLayoutState = () => ({
  enabledDataSourceIds: mockEnabledDataSourceIds,
  knowledgeLayerAvailable: mockKnowledgeLayerAvailable,
  availableDataSources: mockAvailableDataSources,
  setEnabledDataSources: mockSetEnabledDataSources,
  fetchDataSources: mockFetchDataSources,
  sourceCatalog: mockSourceCatalog,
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

vi.mock('@/features/documents/components/file-preview-dialog', () => ({
  FilePreviewDialog: ({ file }: { file: { filename: string } | null }) =>
    file ? <div data-testid="file-preview">{file.filename}</div> : null,
}))

describe('InputArea', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockConversationMessages = []
    mockCurrentSessionId = 'session-1'
    mockComposerPrefill = null
    mockComposerSubject = null
    mockDrafts = {}
    mockMentions = {}
    mockKnowledgeLayerAvailable = true
    mockSourceCatalog = { phase: 'ready' }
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

  test('shows file count badge and inline chips when files are attached', () => {
    vi.mocked(useFileUpload).mockReturnValue({
      uploadFiles: mockUploadFiles,
      deleteFile: mockDeleteFile,
      retryFile: mockRetryFile,
      sessionFiles: [
        { id: 'file-1', fileName: 'doc.pdf', status: 'success', collectionName: 'session-1' },
        { id: 'file-2', fileName: 'doc2.pdf', status: 'uploading', collectionName: 'session-1' },
      ],
      isUploading: false,
      error: null,
      clearError: vi.fn(),
    } as unknown as ReturnType<typeof useFileUpload>)

    render(<InputArea isAuthenticated={true} />)

    expect(screen.getByRole('button', { name: /manage attached files/i })).toHaveTextContent('2')
    expect(screen.getByText('doc.pdf')).toBeInTheDocument()
    expect(screen.getByText('doc2.pdf')).toBeInTheDocument()
  })

  test('a still-uploading file chip is not clickable to open a preview', () => {
    vi.mocked(useFileUpload).mockReturnValue({
      uploadFiles: mockUploadFiles,
      deleteFile: mockDeleteFile,
      retryFile: mockRetryFile,
      sessionFiles: [
        { id: 'file-1', fileName: 'up.pdf', status: 'uploading', collectionName: 'session-1' },
      ],
      isUploading: false,
      error: null,
      clearError: vi.fn(),
    } as unknown as ReturnType<typeof useFileUpload>)

    render(<InputArea isAuthenticated={true} />)

    expect(screen.queryByRole('button', { name: /open file: up\.pdf/i })).not.toBeInTheDocument()
    expect(screen.queryByTestId('file-preview')).not.toBeInTheDocument()
  })

  test('removing an inline file chip calls deleteFile', async () => {
    const user = userEvent.setup()
    vi.mocked(useFileUpload).mockReturnValue({
      uploadFiles: mockUploadFiles,
      deleteFile: mockDeleteFile,
      retryFile: mockRetryFile,
      sessionFiles: [
        { id: 'file-1', fileName: 'doc.pdf', status: 'success', collectionName: 'session-1' },
      ],
      isUploading: false,
      error: null,
      clearError: vi.fn(),
    } as unknown as ReturnType<typeof useFileUpload>)

    render(<InputArea isAuthenticated={true} />)

    await user.click(screen.getByRole('button', { name: /remove file: doc\.pdf/i }))
    expect(mockDeleteFile).toHaveBeenCalledWith('file-1')
  })

  test('a chip stays the same element when a sync gives its file the server id', () => {
    const withId = (id: string) =>
      vi.mocked(useFileUpload).mockReturnValue({
        uploadFiles: mockUploadFiles,
        deleteFile: mockDeleteFile,
        retryFile: mockRetryFile,
        sessionFiles: [{ id, fileName: 'doc.pdf', status: 'success', collectionName: 'session-1' }],
        isUploading: false,
        error: null,
        clearError: vi.fn(),
      } as unknown as ReturnType<typeof useFileUpload>)
    withId('local-1')
    const { rerender } = render(<InputArea isAuthenticated={true} />)
    const chip = screen.getByRole('button', { name: /open file: doc\.pdf/i })

    withId('server-1')
    rerender(<InputArea isAuthenticated={false} />)
    rerender(<InputArea isAuthenticated={true} />)

    expect(screen.getByRole('button', { name: /open file: doc\.pdf/i })).toBe(chip)
  })

  const lastDropZone = () => vi.mocked(useFileDragDrop).mock.calls.at(-1)?.[0]

  test('offers the chat panel its attach path while the reader may attach', () => {
    render(
      <ChatDropZone>
        <InputArea isAuthenticated={true} />
      </ChatDropZone>
    )

    expect(lastDropZone()).toMatchObject({ disabled: false, refusal: null })
  })

  test('takes files while the source catalog loads, so it does not flash refused on arrival', () => {
    mockKnowledgeLayerAvailable = false
    mockSourceCatalog = { phase: 'loading' }
    render(
      <ChatDropZone>
        <InputArea isAuthenticated={true} />
      </ChatDropZone>
    )

    expect(lastDropZone()).toMatchObject({ refusal: null })
  })

  test('refuses files once the catalog says this office has no knowledge layer', () => {
    mockKnowledgeLayerAvailable = false
    render(
      <ChatDropZone>
        <InputArea isAuthenticated={true} />
      </ChatDropZone>
    )

    expect(lastDropZone()?.refusal).toEqual(expect.any(String))
  })

  test('says why a drop is refused while the agent answers, instead of letting it vanish', () => {
    mockIsStreaming = true
    vi.mocked(useIsCurrentSessionBusy).mockReturnValue(true)
    render(
      <ChatDropZone>
        <InputArea isAuthenticated={true} />
      </ChatDropZone>
    )

    expect(lastDropZone()).toMatchObject({
      disabled: false,
      refusal: `${PRODUCT_NAME} is answering. Attach files once the answer is complete.`,
    })
  })

  const pasteInto = (field: HTMLElement, files: File[], html: string) =>
    fireEvent.paste(field, {
      clipboardData: { files, getData: (type: string) => (type === 'text/html' ? html : '') },
    })

  test('cells copied from a spreadsheet are pasted as text, not as the picture of them', async () => {
    render(<InputArea isAuthenticated={true} />)

    const leftToTheField = pasteInto(
      screen.getByRole('textbox'),
      [new File(['png'], 'image.png', { type: 'image/png' })],
      '<table><tr><td>Raum</td><td>12 m²</td></tr></table>'
    )

    expect(leftToTheField).toBe(true)
    await Promise.resolve()
    expect(mockUploadFiles).not.toHaveBeenCalled()
  })

  test('a copied file is attached', async () => {
    render(<InputArea isAuthenticated={true} />)

    const leftToTheField = pasteInto(
      screen.getByRole('textbox'),
      [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })],
      ''
    )

    expect(leftToTheField).toBe(false)
    await waitFor(() => expect(mockUploadFiles).toHaveBeenCalled())
  })

  test('is no drop target for a reader who is not signed in', () => {
    render(
      <ChatDropZone>
        <InputArea isAuthenticated={false} />
      </ChatDropZone>
    )

    expect(lastDropZone()).toMatchObject({ disabled: true })
  })

  describe('the composer states where an attached file goes', () => {
    const DESTINATION = 'Files from here belong to this chat only.'

    test('names the destination alongside the attached-file chips', () => {
      vi.mocked(useFileUpload).mockReturnValue({
        uploadFiles: mockUploadFiles,
        deleteFile: mockDeleteFile,
        retryFile: mockRetryFile,
        sessionFiles: [
          { id: 'file-1', fileName: 'doc.pdf', status: 'success', collectionName: 'session-1' },
        ],
        isUploading: false,
        error: null,
        clearError: vi.fn(),
      } as unknown as ReturnType<typeof useFileUpload>)

      render(<InputArea isAuthenticated={true} />)

      expect(screen.getByTestId('upload-destination')).toHaveTextContent(DESTINATION)
    })

    test('names it at the moment of the drop, where the decision is made', () => {
      vi.mocked(useFileDragDrop).mockReturnValue({
        isDragging: true,
        isUnsupportedDrag: false,
        refusal: null,
        dragHandlers: {
          onDragEnter: vi.fn(),
          onDragLeave: vi.fn(),
          onDragOver: vi.fn(),
          onDrop: vi.fn(),
        },
      })

      render(
        <ChatDropZone>
          <InputArea isAuthenticated={true} />
        </ChatDropZone>
      )

      const overlay = screen.getByTestId('chat-drop-overlay')
      expect(overlay).toHaveTextContent('Drop files to upload')
      expect(within(overlay).getByTestId('upload-destination')).toHaveTextContent(DESTINATION)
    })
  })
})
