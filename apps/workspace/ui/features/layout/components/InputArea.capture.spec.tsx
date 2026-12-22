import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { displayNone } from '@/test-utils/display-none'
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
import { useEffortStore } from '@/features/chat/stores/effort-store'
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
  useEffortStore.setState({ orgDefault: 'medium', draft: null, byConversation: {} })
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

describe('the effort dial in a narrow card', () => {
  const dial = () => screen.getByTestId('effort-dial-trigger')
  let narrowCard: { mockRestore: () => void } | null = null
  const outOfTheRow = () => {
    const computed = globalThis.getComputedStyle.bind(globalThis)
    narrowCard = vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const style = computed(element, pseudo)
      if (!(element instanceof HTMLElement) || element.dataset.testid !== 'effort-dial-trigger') return style
      return displayNone(style)
    })
  }
  afterEach(() => {
    narrowCard?.mockRestore()
    narrowCard = null
    useChatStore.setState({ isStreaming: false })
  })

  test('leaves the row while a phone rests its composer, else on a touch screen only inside a card under 18.5rem, a screen under 352px, so a 360 or 375px phone keeps it, and with a mouse in any narrow card', () => {
    pointer(true)
    render(<InputArea isAuthenticated={true} />)

    const hides = [...dial().classList].filter((name) => /(^|:)hidden$/.test(name) && !name.includes('[&'))
    expect(hides).toEqual(['@max-sm:pointer-fine:hidden', '@max-[18.5rem]:pointer-coarse:hidden', 'phone:group-data-resting/composer:hidden'])
  })

  test('is then the last entry of the paperclip\'s menu, „Effort: Medium“, and opens the same slider from there', async () => {
    pointer(true)
    outOfTheRow()
    render(<InputArea isAuthenticated={true} />)

    const menu = await openAttachMenu()
    const entry = within(menu).getByTestId('composer-attach-effort')
    expect(entry).toHaveTextContent('Effort: Medium')
    expect(entry).toHaveAttribute('aria-haspopup', 'dialog')
    expect(menu.lastElementChild).toBe(entry)

    await userEvent.setup().click(entry)
    expect(await screen.findByTestId('effort-dial-slider')).toHaveAttribute('aria-valuetext', 'Medium')
  })

  test('the paperclip tells a screen reader the effort is behind it, and Escape in the slider puts focus back on it', async () => {
    pointer(true)
    outOfTheRow()
    render(<InputArea isAuthenticated={true} />)
    expect(attach()).toHaveAccessibleDescription('Effort: Medium')

    const user = userEvent.setup()
    await user.click(attach())
    const menu = await screen.findByTestId('composer-attach-menu')
    await user.click(within(menu).getByTestId('composer-attach-effort'))
    const slider = await screen.findByTestId('effort-dial-slider')
    await waitFor(() => expect(slider).toHaveFocus())

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('effort-dial')).not.toBeInTheDocument())
    await waitFor(() => expect(attach()).toHaveFocus())
  })

  test(`while ${PRODUCT_NAME} answers the menu still opens: the three ways to attach are off and say why, and „Effort“ works`, async () => {
    pointer(true)
    outOfTheRow()
    useChatStore.setState({ isStreaming: true })
    render(<InputArea isAuthenticated={true} />)
    expect(attach()).toBeEnabled()

    const menu = await openAttachMenu()
    for (const way of ['composer-attach-camera', 'composer-attach-library', 'composer-attach-file']) {
      expect(within(menu).getByTestId(way)).toHaveAttribute('data-disabled')
    }
    const reason = `${PRODUCT_NAME} is answering. Attach files once the answer is complete.`
    expect(within(menu).getByTestId('composer-attach-refusal')).toHaveTextContent(reason)
    expect(menu).toHaveAccessibleDescription(reason)
    const entry = within(menu).getByTestId('composer-attach-effort')
    expect(entry).not.toHaveAttribute('data-disabled')

    await userEvent.setup().click(entry)
    expect(await screen.findByTestId('effort-dial-slider')).toHaveAttribute('aria-valuetext', 'Medium')
  })

  test('a card wide enough keeps it in the row and out of the menu, and the paperclip describes nothing', async () => {
    pointer(true)
    render(<InputArea isAuthenticated={true} />)

    expect(attach()).not.toHaveAttribute('aria-describedby')
    await openAttachMenu()
    expect(screen.queryByTestId('composer-attach-effort')).not.toBeInTheDocument()
  })

  test('with a mouse in a narrow card the paperclip opens a menu of files and effort, without a camera', async () => {
    pointer(false)
    outOfTheRow()
    render(<InputArea isAuthenticated={true} />)

    const menu = await openAttachMenu()
    expect(within(menu).getByTestId('composer-attach-file')).toBeInTheDocument()
    expect(within(menu).getByTestId('composer-attach-effort')).toHaveTextContent('Effort: Medium')
    expect(within(menu).queryByTestId('composer-attach-camera')).not.toBeInTheDocument()
  })

  test('with a mouse the paperclip opens the file picker and the dial stays in the row', async () => {
    pointer(false)
    render(<InputArea isAuthenticated={true} />)

    await userEvent.setup().click(attach())
    expect(screen.queryByTestId('composer-attach-menu')).not.toBeInTheDocument()
    expect(dial()).toBeVisible()
  })

  test(`with a mouse, while ${PRODUCT_NAME} answers, the paperclip is off and its title says why`, () => {
    pointer(false)
    useChatStore.setState({ isStreaming: true })
    render(<InputArea isAuthenticated={true} />)

    expect(attach()).toBeDisabled()
    expect(attach()).toHaveAttribute('title', `${PRODUCT_NAME} is answering. Attach files once the answer is complete.`)
  })
})
