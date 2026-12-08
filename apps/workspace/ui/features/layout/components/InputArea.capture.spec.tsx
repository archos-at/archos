import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FileUploadConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'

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

const upload = vi.hoisted(() => ({ config: null as FileUploadConfig | null }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({ authRequired: true, fileUpload: upload.config }),
}))

const mockUploadFiles = vi.fn()
vi.mock('@/features/documents', () => ({
  UploadAnywayButton: () => null,
  useFileUpload: vi.fn(() => ({
    uploadFiles: mockUploadFiles,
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

import { useChatStore } from '@/features/chat/store'
import { useLayoutStore } from '../store'
import { InputArea } from './InputArea'
import { PRODUCT_NAME } from '@/lib/brand'

const PHOTOS_ON = getFileUploadConfigFromEnv({}, { imageUploadEnabled: true, vlmAvailable: true })
const NO_VISION = getFileUploadConfigFromEnv({}, { imageUploadEnabled: true, vlmAvailable: false })

const pointer = (coarse: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: coarse && query === '(pointer: coarse)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList
  )

beforeEach(() => {
  upload.config = PHOTOS_ON
  mockUploadFiles.mockReset()
  useLayoutStore.setState({ knowledgeLayerAvailable: true })
  useChatStore.setState({
    ensureSession: () => 'session-1',
    _ensureConversationExists: vi.fn(async () => undefined),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const attach = () => screen.getByTestId('composer-attach')
const input = (testId: string) => screen.getByTestId(testId) as HTMLInputElement

async function openAttachMenu() {
  const user = userEvent.setup()
  await user.click(attach())
  return screen.findByTestId('composer-attach-menu')
}

describe('attaching on a touch screen', () => {
  test('„Choose file" offers documents only, so iOS does not ask for the photo choice a second time', () => {
    pointer(true)
    render(<InputArea isAuthenticated={true} />)

    const accept = input('composer-file-input').accept.split(',')
    expect(accept).toContain('.pdf')
    expect(accept).not.toContain('.jpg')
    expect(accept).not.toContain('.png')
  })

  test('without a vision model the photo entries stay, disabled, and the menu says why', async () => {
    pointer(true)
    upload.config = NO_VISION
    render(<InputArea isAuthenticated={true} />)

    const menu = await openAttachMenu()

    expect(screen.getByTestId('composer-attach-camera')).toHaveAttribute('data-disabled')
    expect(screen.getByTestId('composer-attach-library')).toHaveAttribute('data-disabled')
    expect(menu).toHaveTextContent(`${PRODUCT_NAME} needs an image model to read them`)
    expect(screen.queryByTestId('composer-camera-input')).not.toBeInTheDocument()
  })
})

describe('the attach menu says where a file it adds lands', () => {
  const inChat = (projectId: string | null) =>
    useChatStore.setState({
      currentConversation: { id: 'c-1', projectId } as unknown as ReturnType<
        typeof useChatStore.getState
      >['currentConversation'],
    })
  afterEach(() => useChatStore.setState({ currentConversation: null }))

  test('in a chat without a project it points to My files, not to a project', async () => {
    pointer(true)
    inChat(null)
    render(<InputArea isAuthenticated={true} />)

    const menu = await openAttachMenu()

    expect(menu).toHaveTextContent('To keep it, upload it under “My files”.')
    expect(menu).not.toHaveTextContent('project')
  })

  test('in a project chat it points to the project files', async () => {
    pointer(true)
    inChat('p-1')
    render(<InputArea isAuthenticated={true} />)

    expect(await openAttachMenu()).toHaveTextContent('For the project files, upload under “Documents”.')
  })
})

describe('a site photo is uploaded under a name of its own', () => {
  test('a camera capture iOS calls image.jpg goes up as „Photo <when it was taken>"', async () => {
    pointer(true)
    render(<InputArea isAuthenticated={true} />)
    const taken = new Date(2026, 9, 15, 14, 32, 5).getTime()
    const capture = new File(['jpeg'], 'image.jpg', { type: 'image/jpeg', lastModified: taken })

    await act(async () => {
      fireEvent.change(input('composer-camera-input'), { target: { files: [capture] } })
    })

    await waitFor(() => expect(mockUploadFiles).toHaveBeenCalled())
    const [files] = mockUploadFiles.mock.calls[0]! as [File[]]
    expect(files.map((file) => file.name)).toEqual(['Photo 2026-10-15 14-32-05.jpg'])
  })
})
