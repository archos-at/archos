import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Conversation } from '@/features/chat/types'
import { PRODUCT_NAME } from '@/lib/brand'
import type { MentionCandidatesResponse } from '@/lib/mentions/types'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }))
const sendMessage = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/features/chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/chat')>()),
  useWebSocketChat: vi.fn(() => ({
    sendMessage,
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

import { InputArea } from './InputArea'
import { useChatStore } from '@/features/chat/store'

const CANDIDATES: MentionCandidatesResponse = {
  candidates: [
    {
      targetId: 'agent:piloti',
      person: { userId: 'agent:piloti', name: PRODUCT_NAME, email: null, profilePictureUrl: null },
      isAgent: true,
      isParticipant: true,
      needsInvite: false,
    },
    {
      targetId: 'u-anna',
      person: { userId: 'u-anna', name: 'Anna Weber', email: 'anna@example.com', profilePictureUrl: null },
      isAgent: false,
      isParticipant: false,
      needsInvite: true,
    },
  ],
  canInvite: true,
}

function fakeServer(existing: readonly string[] = []) {
  const created = new Set(existing)
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST' && url.endsWith('/api/conversations')) {
      const { id } = JSON.parse(String(init.body)) as { id: string }
      await new Promise((resolve) => setTimeout(resolve, 30))
      created.add(id)
      return new Response(JSON.stringify({ id }), { status: 201 })
    }
    const candidates = url.match(/\/api\/conversations\/([^/]+)\/mention-candidates/)
    if (candidates && created.has(decodeURIComponent(candidates[1]))) {
      return new Response(JSON.stringify(CANDIDATES), { status: 200 })
    }
    return new Response('{}', { status: 404 })
  })
}

async function typeAtAndWaitForAnna(): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('textbox'))
  await user.keyboard('@')
  await waitFor(() => expect(screen.getByTestId('mention-picker')).toHaveTextContent('Anna Weber'), {
    timeout: 3000,
  })
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('InputArea — a draft that names a colleague', () => {
  const chat = (id: string) =>
    ({ id, userId: 'u1', title: id, messages: [], createdAt: new Date(), updatedAt: new Date(), projectId: 'p1' }) as unknown as Conversation
  const [first, second] = [chat('s_first'), chat('s_second')]
  const composer = () => render(<InputArea isAuthenticated canCollaborate connectionMode="sse" />)
  const open = (conversation: Conversation) => {
    act(() => {
      useChatStore.setState({ currentConversation: conversation })
    })
  }
  const send = async () => userEvent.setup().click(screen.getByRole('button', { name: /send message/i }))
  const namesAnna = expect.objectContaining({ mentions: [{ targetId: 'u-anna', display: 'Anna Weber' }] })

  beforeEach(async () => {
    sendMessage.mockClear()
    vi.stubGlobal('fetch', fakeServer(['s_first', 's_second']))
    useChatStore.setState({ currentUserId: 'u1', projectId: 'p1', currentConversation: first, conversations: [first, second], composerDrafts: {}, composerMentions: {} })
  })

  async function draftForAnna(): Promise<void> {
    await typeAtAndWaitForAnna()
    await userEvent.setup().click(screen.getByText('Anna Weber'))
    await userEvent.setup().type(screen.getByRole('textbox'), 'passt das Geländer?')
  }

  test('still goes to them after the composer was away', async () => {
    const { unmount } = composer()
    await draftForAnna()
    unmount()

    composer()
    expect(screen.getByRole('textbox')).toHaveValue('@Anna Weber passt das Geländer?')
    await send()
    expect(sendMessage).toHaveBeenCalledWith('@Anna Weber passt das Geländer?', namesAnna)
  })

  test('still goes to them after a message was sent in another chat', async () => {
    composer()
    await draftForAnna()
    open(second)
    await userEvent.setup().type(screen.getByRole('textbox'), 'Und hier?')
    await send()
    open(first)

    await send()
    expect(sendMessage).toHaveBeenLastCalledWith('@Anna Weber passt das Geländer?', namesAnna)
  })

  test('is forgotten once it is sent', async () => {
    composer()
    await draftForAnna()
    await send()
    await userEvent.setup().type(screen.getByRole('textbox'), '@Anna Weber weiß es')
    await send()
    expect(sendMessage).toHaveBeenLastCalledWith('@Anna Weber weiß es')
  })
})

describe('InputArea — the first @ of a new chat', () => {

  test('creates the conversation and lists the colleagues', async () => {
    vi.stubGlobal('fetch', fakeServer())
    useChatStore.setState({ currentUserId: 'u1', projectId: 'p1', currentConversation: null, conversations: [] })
    render(<InputArea isAuthenticated canCollaborate connectionMode="sse" />)

    await typeAtAndWaitForAnna()
  })

  test('still lists them after @ was used in the previous chat', async () => {
    vi.stubGlobal('fetch', fakeServer(['s_earlier']))
    const earlier = {
      id: 's_earlier',
      userId: 'u1',
      title: 'Vorher',
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      projectId: 'p1',
    } as unknown as Conversation
    useChatStore.setState({ currentUserId: 'u1', projectId: 'p1', currentConversation: earlier, conversations: [earlier] })
    render(<InputArea isAuthenticated canCollaborate connectionMode="sse" />)
    await typeAtAndWaitForAnna()

    const user = userEvent.setup()
    await user.keyboard('{Escape}{Backspace}')
    act(() => useChatStore.getState().startNewSessionDraft())

    await typeAtAndWaitForAnna()
    expect(useChatStore.getState().currentConversation?.id).not.toBe('s_earlier')
  })
})
