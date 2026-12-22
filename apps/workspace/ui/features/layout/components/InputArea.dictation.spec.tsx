import { render, screen, fireEvent } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import type { DictationButtonProps } from '@/features/dictation'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }))
vi.mock('@/features/chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/chat')>()),
  useWebSocketChat: vi.fn(() => ({
    sendMessage: vi.fn(),
    isStreaming: false,
    isLoading: false,
    respondToInteraction: vi.fn(),
    noteSendIntent: vi.fn(),
    pendingInteraction: null,
  })),
  useIsCurrentSessionBusy: vi.fn(() => false),
}))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ idToken: 'test-token', authRequired: true }) }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))
vi.mock('@/features/documents', () => ({
  UploadAnywayButton: () => null,
  useFileUpload: vi.fn(() => ({
    uploadFiles: vi.fn(),
    sessionFiles: [],
    deleteFile: vi.fn(),
    retryFile: vi.fn(),
    isUploading: false,
    error: null,
    clearError: vi.fn(),
  })),
  useFileDragDrop: vi.fn(() => ({
    isDragging: false,
    isUnsupportedDrag: false,
    dragHandlers: { onDragEnter: vi.fn(), onDragLeave: vi.fn(), onDragOver: vi.fn(), onDrop: vi.fn() },
  })),
}))
vi.mock('./FileSourcesTab', () => ({ FileSourcesTab: () => null }))
vi.mock('@/features/documents/components/file-preview-dialog', () => ({ FilePreviewDialog: () => null }))

vi.mock('@/features/dictation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/dictation')>()),
  DictationButton: ({ onTranscript, onError, readContext, channel }: DictationButtonProps) => (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.dataset.context = readContext?.() ?? ''
        }}
      >
        read context
      </button>
      <button type="button" onClick={() => onTranscript('the fire rating')}>
        fake transcript
      </button>
      <button type="button" onClick={() => onError('The recording could not be transcribed.')}>
        fake failure
      </button>
      <button
        type="button"
        onClick={() =>
          channel?.publish({ state: { phase: 'recording', elapsedSeconds: 1, levels: [] }, toggle: vi.fn(), release: vi.fn() })
        }
      >
        fake recording
      </button>
    </>
  ),
}))

import { useChatStore } from '@/features/chat/store'
import { InputArea } from './InputArea'

function composer(): HTMLTextAreaElement {
  return screen.getByRole('textbox') as HTMLTextAreaElement
}

describe('InputArea dictation', () => {
  test('a recording opens the resting composer, so its strip has a row of its own', () => {
    const before = useChatStore.getState().currentConversation
    onTestFinished(() => void useChatStore.setState({ currentConversation: before }))
    const now = new Date()
    useChatStore.setState({
      currentConversation: {
        id: 'chat-1', userId: 'u1', projectId: null, title: 'Fluchtwege', createdAt: now, updatedAt: now,
        messages: [{ id: 'm1', role: 'user', content: 'Welche Fluchtweglänge gilt?', timestamp: now }],
      },
    })
    const { container } = render(<InputArea isAuthenticated={true} />)
    expect(container.querySelector('[data-resting]')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'fake recording' }))

    expect(screen.getByTestId('dictation-strip')).toBeInTheDocument()
    expect(container.querySelector('[data-resting]')).toBeNull()
  })

  test('appends to the end when the composer never had a caret', async () => {
    render(<InputArea isAuthenticated={true} />)

    fireEvent.click(screen.getByRole('button', { name: 'fake transcript' }))

    expect(composer().value).toBe('the fire rating')
  })

  test('inserts at the caret and keeps the text around it', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)
    await user.type(composer(), 'Prüf bitte im Stiegenhaus.')
    composer().setSelectionRange(10, 10)
    fireEvent.select(composer())

    fireEvent.click(screen.getByRole('button', { name: 'fake transcript' }))

    expect(composer().value).toBe('Prüf bitte the fire rating im Stiegenhaus.')
  })

  test('a caret placed without a select event is still found, through the blur', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)
    await user.type(composer(), 'Prüf bitte im Stiegenhaus.')
    composer().setSelectionRange(10, 10)
    fireEvent.blur(composer())

    fireEvent.click(screen.getByRole('button', { name: 'fake transcript' }))

    expect(composer().value).toBe('Prüf bitte the fire rating im Stiegenhaus.')
  })

  test('a failure shows inline and the message stays as it was', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)
    await user.type(composer(), 'Mein Entwurf')

    fireEvent.click(screen.getByRole('button', { name: 'fake failure' }))

    expect(screen.getByRole('alert').textContent).toContain('The recording could not be transcribed.')
    expect(composer().value).toBe('Mein Entwurf')
  })

  test('the cleanup reads only the draft before the caret, masked like a chat message', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated={true} />)
    const draft = 'Bitte an AT61 1904 3002 3457 3201 überweisen. Danach:'
    await user.type(composer(), draft)
    const caret = draft.indexOf(' Danach')
    composer().setSelectionRange(caret, caret)
    fireEvent.select(composer())

    const reader = screen.getByRole('button', { name: 'read context' })
    fireEvent.click(reader)

    expect(reader.dataset.context).toBe('Bitte an [IBAN entfernt] überweisen.')
  })
})
