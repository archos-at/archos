import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import type { ComposerPrefill, ComposerSubject } from '@/features/chat/types'
import { InputArea } from './InputArea'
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
let mockIsStreaming = false
const mockStopStreaming = vi.fn()
const mockStartNewSessionDraft = vi.fn()

const mockSaveDataSourcesToConversation = vi.fn()

const mockEnsureConversationExists = vi.fn(async () => {})

function mockChatState() {
  return {
    currentConversation: mockCurrentSessionId
      ? { id: mockCurrentSessionId, projectId: 'project-1', messages: mockConversationMessages }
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
    composerPrefill: mockComposerPrefill,
    consumeComposerPrefill: vi.fn(() => {
      const value = mockComposerPrefill
      mockComposerPrefill = null
      return value
    }),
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

const mockTemporary = vi.hoisted(() => ({ pressed: false }))
let mockPathname: string | null = null
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => mockPathname,
}))

vi.mock('@/features/chat/conversation-privacy', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/chat/conversation-privacy')>()),
  useTemporarySwitch: () => ({ pressed: mockTemporary.pressed, pending: false, statement: null, sendBlocked: false }),
}))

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

const authState = { isLoading: false }
vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ idToken: 'test-token', authRequired: true, isLoading: authState.isLoading }),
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
    mockTemporary.pressed = false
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

  test('lands its controls without easing until the session is confirmed, so a load does not fade them up', () => {
    const { rerender } = render(<InputArea isAuthenticated={false} />)
    const root = screen.getByTestId('composer-root')
    expect(root).toHaveAttribute('data-arriving')
    expect(root.className).toContain('data-arriving:**:transition-none')

    rerender(<InputArea isAuthenticated={true} />)
    expect(screen.getByTestId('composer-root')).not.toHaveAttribute('data-arriving')
  })

  test('a composer that mounts signed in, as after a switch, has nothing to land', () => {
    render(<InputArea isAuthenticated={true} />)
    expect(screen.getByTestId('composer-root')).not.toHaveAttribute('data-arriving')
  })

  test('a temporary chat swaps the card’s shadow for a dashed ink line, on colour alone and with no change of size', () => {
    const { unmount } = render(<InputArea isAuthenticated={true} />)
    const card = (): HTMLElement => screen.getByTestId('composer-root').querySelector('.\\@container') as HTMLElement
    expect(card()).not.toHaveAttribute('data-temporary')
    expect(card()).toHaveClass('outline-dashed', 'outline-transparent', 'shadow-md')
    unmount()

    mockTemporary.pressed = true
    render(<InputArea isAuthenticated={true} />)
    expect(card()).toHaveAttribute('data-temporary')
    expect(card()).toHaveClass('outline-dashed', 'outline-foreground', 'shadow-none')
    expect(card()).toHaveClass('transition-[outline-color,box-shadow]', 'duration-quick', 'motion-reduce:transition-none')
  })

  test('fits a chat column narrower than its actions, as beside a document on a tablet: they wrap, and Send stays last and whole', () => {
    render(<InputArea isAuthenticated={true} />)
    const actions = screen.getByTestId('composer-actions')
    expect(actions).toHaveClass('flex-wrap', 'min-w-0', 'justify-end')
    expect(actions).not.toHaveClass('shrink-0')

    const send = screen.getByRole('button', { name: /send message/i })
    expect(actions.lastElementChild).toBe(send)
    expect(send).toHaveClass('shrink-0')
  })

  test('folds its row by the card and its sides by the chat column, not the screen, so a chat column beside a document on a tablet folds as a phone does', () => {
    render(<InputArea isAuthenticated={true} />)
    const classesOf = (elements: Element[]): string[] => elements.flatMap((element) => [...element.classList])
    const row = screen.getByTestId('composer-actions').closest('.flex-wrap:not([data-testid])')
    expect(row).not.toBeNull()
    const viewportFolds = classesOf([row!, ...row!.querySelectorAll('*')]).filter((name) =>
      /(^|:)(max-)?(sm|md|lg|xl|2xl):/.test(name)
    )
    expect(viewportFolds).toEqual([])

    const root = screen.getByTestId('composer-root')
    const card = root.querySelector('.\\@container')!
    const sides = classesOf([root, card])
    expect(sides.filter((name) => /(^|:)(max-)?(sm|md|lg|xl|2xl):p[xlrse]-/.test(name))).toEqual([])
    expect(sides.filter((name) => name.startsWith('@min-[40rem]/chat:p'))).toHaveLength(3)
  })

  test('does not render the Auto mode selector button', () => {
    render(<InputArea isAuthenticated={true} />)

    expect(screen.queryByText('Auto')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /query type/i })).not.toBeInTheDocument()
  })

  test('renders text area with default placeholder', () => {
    render(<InputArea isAuthenticated={true} />)

    expect(
      screen.getByPlaceholderText(`Ask ${PRODUCT_NAME} about this project …`)
    ).toBeInTheDocument()
  })

  test('renders with custom placeholder', () => {
    render(<InputArea isAuthenticated={true} placeholder="Type your question" />)

    expect(screen.getByPlaceholderText('Type your question')).toBeInTheDocument()
  })

  test('asks a plain question while a file is the subject: the bar above names it, the field does not again', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => null }))
    mockComposerSubject = {
      resourceType: 'document',
      resourceId: 'doc-1',
      title: 'EG_Grundriss_Index_B.pdf',
      filename: 'EG_Grundriss_Index_B.pdf',
      shelf: 'project',
    }
    try {
      render(<InputArea isAuthenticated={true} />)

      expect(screen.getByPlaceholderText('Ask a question …')).toBeInTheDocument()
      expect(screen.queryByPlaceholderText(/EG_Grundriss_Index_B/)).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('shows sign in placeholder when not authenticated', () => {
    render(<InputArea isAuthenticated={false} />)

    expect(screen.getByPlaceholderText('Sign in to start working')).toBeInTheDocument()
  })

  test('keeps the signed-in placeholder while the sign-in is still loading, so the field does not change size when it settles', () => {
    authState.isLoading = true
    try {
      render(<InputArea isAuthenticated={false} />)
      expect(screen.queryByPlaceholderText('Sign in to start working')).not.toBeInTheDocument()
    } finally {
      authState.isLoading = false
    }
  })

  test.each([
    ['/app/projects/p-1/chat', `Ask ${PRODUCT_NAME} about this project …`],
    ['/app/personal/chat', `Ask ${PRODUCT_NAME} anything …`],
  ])('a new chat on %s words its placeholder for its side from the first paint, before the store knows the side', (path, wording) => {
    const before = mockCurrentSessionId
    mockCurrentSessionId = null
    mockPathname = path
    try {
      render(<InputArea isAuthenticated={true} />)
      expect(screen.getByPlaceholderText(wording)).toBeInTheDocument()
    } finally {
      mockCurrentSessionId = before
      mockPathname = null
    }
  })

  test('takes text while the sign-in is still loading, and files it as the draft once it is settled', async () => {
    const before = mockDrafts
    mockDrafts = {}
    authState.isLoading = true
    try {
      const { rerender } = render(<InputArea isAuthenticated={false} />)
      const field = screen.getByRole('textbox')
      expect(field).toBeEnabled()
      await userEvent.type(field, 'Früh getippt')
      expect(mockDrafts).toEqual({})
      authState.isLoading = false
      rerender(<InputArea isAuthenticated={true} />)
      expect(field).toHaveValue('Früh getippt')
      expect(Object.values(mockDrafts)).toEqual(['Früh getippt'])
    } finally {
      authState.isLoading = false
      mockDrafts = before
    }
  })

  test('disables input when not authenticated', () => {
    render(<InputArea isAuthenticated={false} />)

    expect(screen.getByRole('textbox')).toBeDisabled()
  })

  test('disables send button when message is empty', () => {
    render(<InputArea isAuthenticated={true} />)

    expect(screen.getByRole('button', { name: /send message/i })).toBeDisabled()
  })

  test('all composer controls are keyboard reachable via tab', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)

    const input = screen.getByRole('textbox')
    await user.tab()
    expect(input).toHaveFocus()

    await user.type(input, 'Hello')

    await user.tab()
    expect(screen.getByRole('button', { name: /turn on temporary chat/i })).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: /effort: medium/i })).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: /attach files/i })).toHaveFocus()

    await user.tab()
    expect(screen.getByTestId('dictation-unavailable')).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: /send message/i })).toHaveFocus()
  })

  test('enables send button when message is typed', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello')

    expect(screen.getByRole('button', { name: /send message/i })).not.toBeDisabled()
  })

  test('calls sendMessage when send button is clicked', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello world')
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(mockSendMessage).toHaveBeenCalledWith('Hello world')
  })

  test('clears input after sending message', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello world')
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(input).toHaveValue('')
  })

  test('sends message on Enter key', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello world{enter}')

    expect(mockSendMessage).toHaveBeenCalledWith('Hello world')
  })

  test('sends message on Cmd+Enter (Meta)', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello world')
    await user.keyboard('{Meta>}{Enter}{/Meta}')

    expect(mockSendMessage).toHaveBeenCalledTimes(1)
    expect(mockSendMessage).toHaveBeenCalledWith('Hello world')
  })

  test('sends message on Ctrl+Enter', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'Hello world')
    await user.keyboard('{Control>}{Enter}{/Control}')

    expect(mockSendMessage).toHaveBeenCalledTimes(1)
    expect(mockSendMessage).toHaveBeenCalledWith('Hello world')
  })

  test('Shift+Enter inserts a newline and does not send', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} connectionMode="sse" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'line one')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await user.type(input, 'line two')

    expect(mockSendMessage).not.toHaveBeenCalled()
    expect(input).toHaveValue('line one\nline two')
  })

  test('renders attach files button', () => {
    render(<InputArea isAuthenticated={true} />)

    expect(screen.getByRole('button', { name: /attach files/i })).toBeInTheDocument()
  })

  test('shows response mode placeholder when pending interaction', () => {
    vi.mocked(useWebSocketChat).mockReturnValue({
      sendMessage: mockSendMessage,
      isStreaming: false,
      isLoading: false,
      respondToInteraction: mockRespondToInteraction,
      noteSendIntent: mockNoteSendIntent,
      pendingInteraction: { id: 'prompt-1', type: 'input', content: 'Please provide more details' },
    } as unknown as ReturnType<typeof useWebSocketChat>)

    render(<InputArea isAuthenticated={true} connectionMode="websocket" />)

    expect(screen.getByPlaceholderText(`Type your response to ${PRODUCT_NAME}...`)).toBeInTheDocument()
  })

  test('calls respondToInteraction in response mode', async () => {
    const user = userEvent.setup()
    vi.mocked(useWebSocketChat).mockReturnValue({
      sendMessage: mockSendMessage,
      isStreaming: false,
      isLoading: false,
      respondToInteraction: mockRespondToInteraction,
      noteSendIntent: mockNoteSendIntent,
      pendingInteraction: { id: 'prompt-1', type: 'input', content: 'Please provide more details' },
    } as unknown as ReturnType<typeof useWebSocketChat>)

    render(<InputArea isAuthenticated={true} connectionMode="websocket" />)

    const input = screen.getByRole('textbox')
    await user.type(input, 'My response')
    await user.click(screen.getByRole('button', { name: /send response/i }))

    expect(mockRespondToInteraction).toHaveBeenCalledWith('My response')
    expect(mockSendMessage).not.toHaveBeenCalled()
  })


  test('the AI notice shows under the composer of a running chat; an empty one keeps its row unseen, so the composer never grows', () => {
    const { unmount } = render(<InputArea isAuthenticated />)
    const reserved = screen.getByTestId('ai-disclosure')
    expect(reserved).toHaveClass('opacity-0')
    expect(reserved).toHaveAttribute('aria-hidden', 'true')
    unmount()

    mockConversationMessages = [{ id: 'm1', role: 'user', content: 'Wie viele Stellplätze?' }]
    render(<InputArea isAuthenticated />)

    const shown = screen.getByTestId('ai-disclosure')
    expect(shown).toHaveTextContent(new RegExp(`^${PRODUCT_NAME} is an AI`))
    expect(shown).not.toHaveClass('opacity-0')
    expect(shown).not.toHaveAttribute('aria-hidden')
    expect(shown.className).not.toMatch(/bg-/)
  })
})
