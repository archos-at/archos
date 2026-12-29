import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render } from '@/test-utils'
import { noteNavigationStart } from '@/shared/utils/settle-address'
import { ProjectChatClient } from './project-chat-client'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import type { LinkAsk, ServerSideListing } from '@/features/chat/stores/server-sides'

let mockSearchParams = new URLSearchParams()
const mockReplace = vi.fn()
const mockRefresh = vi.fn()
const router = { replace: mockReplace, push: vi.fn(), refresh: mockRefresh }

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => mockSearchParams,
}))

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, signIn: vi.fn() }),
}))

vi.mock('@/features/layout', () => ({
  MainLayout: () => <div data-testid="main-layout-stub" />,
}))

vi.mock('@/features/documents/hooks/use-citation-peek', () => ({
  useCitationPeek: vi.fn(),
}))

vi.mock('@/features/documents/stores/file-preview-store', () => ({
  useFilePreviewStore: Object.assign(
    (selector: (state: { file: null }) => unknown) => selector({ file: null }),
    { getState: () => ({ file: null, close: vi.fn() }) }
  ),
}))

const showDocumentBeside = vi.fn(async () => true)
const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))
vi.mock('@/features/documents/lib/open-review', () => ({
  REVIEW_PARAM: 'review',
  showDocumentBeside: (...args: unknown[]) => showDocumentBeside(...(args as [])),
}))

const conversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  id: 'conv-1',
  userId: 'user-1',
  projectId: 'p1',
  jobId: null,
  title: 'Fluchtwege prüfen',
  messages: [],
  createdAt: new Date('2026-09-01T10:00:00Z'),
  updatedAt: new Date('2026-09-01T10:00:00Z'),
  ...overrides,
})

const chatState = {
  currentConversation: null as Conversation | null,
  currentUserId: 'user-1' as string | null,
  conversations: [] as Conversation[],
  serverConversationsLoaded: true as boolean,
  serverSides: {} as Record<string, ServerSideListing>,
  linkAsks: {} as Record<string, LinkAsk>,
  pendingMessagesFor: null as string | null,
  composerSubject: null as { resourceId: string } | null,
  setProjectId: vi.fn(),
  enterSide: vi.fn(),
  loadServerConversations: vi.fn(async () => {}),
  setComposerPrefill: vi.fn(),
  startNewSessionDraft: vi.fn(),
  selectConversation: vi.fn(),
  setPendingMessagesFor: vi.fn((id: string | null) => {
    chatState.pendingMessagesFor = id
  }),
} satisfies DeepPartial<ChatStoreWithHydration>

vi.mock('@/features/chat/store', () => ({
  useChatStore: Object.assign(
    (selector?: StoreSelector<ChatStoreWithHydration>) =>
      selector ? selector(asStoreState<ChatStoreWithHydration>(chatState)) : chatState,
    { getState: () => chatState }
  ),
}))

const clientProps = {
  projectId: 'p1',
  projectName: 'Lacknergasse',
}

describe('ProjectChatClient ?session= hydration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSearchParams = new URLSearchParams()
    chatState.currentConversation = null
    chatState.currentUserId = 'user-1'
    chatState.conversations = []
    chatState.serverConversationsLoaded = true
    chatState.serverSides = {}
    chatState.linkAsks = {}
    chatState.composerSubject = null
    chatState.pendingMessagesFor = null
  })

  test('asks for what is new once a linked chat gives way to an empty one, which the link’s page had left out', () => {
    mockSearchParams = new URLSearchParams('session=conv-1')
    chatState.currentConversation = conversation()
    const arrival = { standing: undefined }
    const { rerender } = render(<ProjectChatClient {...clientProps} arrival={arrival} />)
    expect(mockRefresh).not.toHaveBeenCalled()

    mockSearchParams = new URLSearchParams()
    chatState.currentConversation = null
    rerender(<ProjectChatClient {...clientProps} arrival={arrival} />)
    expect(mockRefresh).toHaveBeenCalledTimes(1)

    rerender(<ProjectChatClient {...clientProps} arrival={{ standing: <p>1 new document</p> }} />)
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  test('a new chat tidies its address, but never over a tap that already leads elsewhere', () => {
    mockSearchParams = new URLSearchParams('new=1')
    window.history.replaceState(null, '', '/app/projects/p1/chat?new=1')
    const { unmount } = render(<ProjectChatClient {...clientProps} />)
    expect(window.location.search).toBe('')
    unmount()

    window.history.replaceState(null, '', '/app/projects/p1/chat?new=1')
    noteNavigationStart('/app/projects/p1/open-points', 'push')
    render(<ProjectChatClient {...clientProps} />)
    expect(chatState.startNewSessionDraft).toHaveBeenCalledTimes(2)
    expect(window.location.search).toBe('?new=1')
    noteNavigationStart('/', 'replace')
  })

  test('the chat page itself enters its project, and gives the scope back when it leaves', () => {
    const { unmount } = render(<ProjectChatClient {...clientProps} />)
    expect(chatState.enterSide).toHaveBeenCalledWith('p1', null, false)
    expect(chatState.loadServerConversations).toHaveBeenCalledWith('p1', 'project')

    unmount()
    expect(chatState.setProjectId).toHaveBeenCalledWith(null)
  })

  test('selects a job-output conversation the sessions panel hides', () => {
    const jobThread = conversation({ id: 'conv-job', jobId: 'job-1' })
    chatState.conversations = [jobThread]
    mockSearchParams = new URLSearchParams('session=conv-job')

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.selectConversation).toHaveBeenCalledWith('conv-job')
  })

  test('never activates another project’s session (UX-8)', () => {
    chatState.conversations = [conversation({ id: 'conv-other', projectId: 'p2' })]
    mockSearchParams = new URLSearchParams('session=conv-other')

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.selectConversation).not.toHaveBeenCalled()
  })

  test('waits for the server list, then resolves a never-seen id', () => {
    mockSearchParams = new URLSearchParams('session=conv-late')
    chatState.conversations = []
    chatState.serverConversationsLoaded = false

    const { rerender } = render(<ProjectChatClient {...clientProps} />)
    expect(chatState.selectConversation).not.toHaveBeenCalled()
    expect(chatState.pendingMessagesFor).toBe('conv-late')

    chatState.conversations = [conversation({ id: 'conv-late' })]
    chatState.serverConversationsLoaded = true
    rerender(<ProjectChatClient {...clientProps} />)

    expect(chatState.selectConversation).toHaveBeenCalledWith('conv-late')
  })

  test('a link enters its project without reopening the chat remembered there', () => {
    mockSearchParams = new URLSearchParams('session=conv-new')

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.enterSide).toHaveBeenCalledWith('p1', 'conv-new', false)
  })

  test('a listing older than the link does not give the linked chat up (QA, the document’s first question)', () => {
    chatState.conversations = [conversation({ id: 'conv-1' })]
    chatState.serverSides = { 'project:p1': { ids: ['conv-1'], since: 1_000 } }
    chatState.linkAsks = { 'conv-new': { at: 1_095 } }
    mockSearchParams = new URLSearchParams('session=conv-new')

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.pendingMessagesFor).toBe('conv-new')
  })

  test('leaves a genuinely unknown id alone for stale handling', () => {
    chatState.conversations = [conversation({ id: 'conv-1' })]
    chatState.serverSides = { 'project:p1': { ids: ['conv-1'], since: 2_000 } }
    chatState.linkAsks = { 'conv-gone': { at: 1_000, unanswered: true } }
    mockSearchParams = new URLSearchParams('session=conv-gone')

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.selectConversation).not.toHaveBeenCalled()
    expect(chatState.pendingMessagesFor).toBeNull()
  })
})

describe('ProjectChatClient review links', () => {
  const DOC = '00000000-0000-4000-8000-0000000000d1'

  beforeEach(() => {
    vi.clearAllMocks()
    chatState.composerSubject = null
    chatState.currentConversation = null
    chatState.conversations = []
  })

  test('opens the document beside the chat and asks nothing', () => {
    mockSearchParams = new URLSearchParams(`session=s1&doc=${DOC}&review=1&mark=ann-7`)

    render(<ProjectChatClient {...clientProps} />)

    expect(showDocumentBeside).toHaveBeenCalledWith(DOC, expect.objectContaining({ projectId: 'p1' }))
    expect(chatState.setComposerPrefill).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('drops doc once the pane has taken the link, still without an ask', () => {
    mockSearchParams = new URLSearchParams(`session=s1&doc=${DOC}&review=1&mark=ann-7`)
    const { rerender } = render(<ProjectChatClient {...clientProps} />)

    mockSearchParams = new URLSearchParams(`session=s1&doc=${DOC}`)
    window.history.replaceState(null, '', `/app/projects/p1/chat?${mockSearchParams}`)
    rerender(<ProjectChatClient {...clientProps} />)

    expect(window.location.search).toBe('?session=s1')
    expect(mockReplace).not.toHaveBeenCalled()
    expect(chatState.setComposerPrefill).not.toHaveBeenCalled()
  })

  test('says so when the linked document is not there', async () => {
    showDocumentBeside.mockResolvedValueOnce(false)
    mockSearchParams = new URLSearchParams(`session=s1&doc=${DOC}&review=1`)

    render(<ProjectChatClient {...clientProps} />)

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.any(String), { id: 'link-gone' }))
  })

  test('still treats a plain ?doc= as the subject of an ask', () => {
    mockSearchParams = new URLSearchParams(`doc=${DOC}`)

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.setComposerPrefill).toHaveBeenCalled()
    expect(showDocumentBeside).not.toHaveBeenCalled()
  })
})

describe('ProjectChatClient ?new=1', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    chatState.currentUserId = 'user-1'
    chatState.conversations = []
  })

  test('leaves the URL in the tick the draft starts, with everything else the link asked for already taken', () => {
    window.history.replaceState(null, '', '/app/projects/p1/chat?new=1&ask=Fluchtweg&run=r1')
    mockSearchParams = new URLSearchParams(window.location.search)

    render(<ProjectChatClient {...clientProps} />)

    expect(chatState.startNewSessionDraft).toHaveBeenCalledTimes(1)
    expect(chatState.setComposerPrefill).toHaveBeenCalledWith('Fluchtweg', undefined, undefined)
    expect(window.location.search).toBe('?run=r1')
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
