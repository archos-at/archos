import { act, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import type { ResourceSharingState } from '@/lib/sharing/types'
import { ChatToolbar } from './ChatToolbar'
import type { ChatMessage } from '@/features/chat/types'
import {
  markConversationMinted,
  markConversationOnServer,
  resetConversationsOnServer,
} from '@/features/chat/conversation-on-server'

let mockSharingState: ResourceSharingState | null = null
let mockBesidePlan = false

vi.mock('@/features/documents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/documents')>()),
  useFilePeekBesideChat: () => mockBesidePlan,
}))
const mockUseSharing = vi.fn()

vi.mock('@/features/collaboration/hooks/use-sharing', () => ({
  useSharing: (...args: unknown[]) => {
    mockUseSharing(...args)
    return {
      state: mockSharingState,
      loading: false,
      loadError: false,
      failure: null,
      dismissFailure: vi.fn(),
      saving: false,
      refresh: vi.fn(),
      setVisibility: vi.fn(async () => true),
      grant: vi.fn(async () => true),
      changeRole: vi.fn(async () => true),
      revoke: vi.fn(async () => true),
      escalate: vi.fn(async () => true),
    }
  },
  useShareCandidates: () => ({ candidates: [], loading: false, error: false, reload: vi.fn() }),
}))

const mockToggleSessionsPanel = vi.fn()

function getLayoutState() {
  return {
    toggleSessionsPanel: mockToggleSessionsPanel,
  }
}

vi.mock('../store', () => ({
  useLayoutStore: vi.fn((selector?: (s: ReturnType<typeof getLayoutState>) => unknown) => {
    const state = getLayoutState()
    return selector ? selector(state) : state
  }),
}))

const mockIsMobile = false
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => mockIsMobile }))
vi.mock('@/shared/hooks/use-connection-presence', () => ({
  useConnectionPresence: () => 'connected',
}))

let mockIsAuthenticated = true

vi.mock('@/adapters/auth', () => ({
  useAuth: vi.fn(() => ({ isAuthenticated: mockIsAuthenticated })),
}))

let mockCurrentSessionId: string | null = 'session-1'
const mockUpdateConversationTitle = vi.fn()

vi.mock('@/features/chat/store', () => ({
  useChatStore: (
    selector: (state: {
      currentConversation: { id: string; messages: ChatMessage[] } | null
      updateConversationTitle: (id: string, title: string) => void
    }) => unknown
  ) =>
    selector({
      currentConversation: mockCurrentSessionId
        ? {
            id: mockCurrentSessionId,
            messages: [],
          }
        : null,
      updateConversationTitle: mockUpdateConversationTitle,
    }),
}))

async function openThreadMenu(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByTestId('thread-menu'))
  await screen.findByRole('menu')
}

async function selectMenuItem(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
): Promise<void> {
  const item = screen.getByTestId(testId)
  await user.hover(item)
  await user.click(item)
}

describe('ChatToolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsAuthenticated = true
    mockCurrentSessionId = 'session-1'
    mockSharingState = null
  })

  describe('phone layout', () => {
    test('who can read the thread is on the phone too', () => {
      mockSharingState = { ...SHARED_STATE, visibility: 'project' }

      render(
        <ChatToolbar
          sessionTitle="My Session"
          isCollaborationEnabled
          conversationId="session-1"
          currentUserId="u-me"
        />,
      )

      const phone = document.querySelector('[data-status-surface="phone"]')
      expect(phone?.querySelector('[data-testid="participant-strip"]')).not.toBeNull()
    })

    test('on a phone one face and the count stand for the readers, so a long title keeps its room', () => {
      const third = { ...SHARED_STATE.entries[1], person: { ...SHARED_STATE.entries[1].person, userId: 'u-bernd', name: 'Bernd Huber' } }
      mockSharingState = { ...SHARED_STATE, entries: [...SHARED_STATE.entries, third] }

      render(
        <ChatToolbar
          sessionTitle="Wiener Garagengesetz — Stellplatzverpflichtung"
          isCollaborationEnabled
          conversationId="session-1"
          currentUserId="u-me"
        />,
      )

      const phone = document.querySelector('[data-status-surface="phone"]')
      expect(phone?.querySelectorAll('[data-testid="person-avatar"]')).toHaveLength(1)
      expect(phone?.querySelector('[data-testid="avatar-stack-overflow"]')).toHaveTextContent('+2')
      expect(document.querySelectorAll('[data-status-surface="desktop"] [data-testid="person-avatar"]')).toHaveLength(3)
    })
  })

  describe('breadcrumb + inline rename', () => {
    test('the title cannot be renamed without an active session', () => {
      mockCurrentSessionId = null
      render(<ChatToolbar sessionTitle="My Session" />)

      expect(screen.getByRole('button', { name: 'My Session' })).toBeDisabled()
    })

    test('the menu opens the inline editor; Enter commits via the store rename action', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)

      await openThreadMenu(user)
      await selectMenuItem(user, 'rename-session')

      const input = await screen.findByRole('textbox', { name: /session title/i }, { timeout: 5000 })
      expect(input).toHaveValue('My Session')

      await user.clear(input)
      await user.type(input, 'Fluchtweg OG2{Enter}')

      expect(mockUpdateConversationTitle).toHaveBeenCalledWith('session-1', 'Fluchtweg OG2')
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    })

    test('Escape cancels the edit without renaming', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)

      await openThreadMenu(user)
      await selectMenuItem(user, 'rename-session')
      const input = await screen.findByRole('textbox', { name: /session title/i }, { timeout: 5000 })
      await user.clear(input)
      await user.type(input, 'discarded{Escape}')

      expect(mockUpdateConversationTitle).not.toHaveBeenCalled()
      expect(screen.getByText('My Session')).toBeInTheDocument()
    })

    test('the field stands in the title’s own box, so „more actions“ stays where it is, and takes more room only as the name outgrows the title', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)
      const title = screen.getByRole('button', { name: /My Session/ })
      const box = title.parentElement!

      await user.click(title)
      const input = screen.getByRole<HTMLInputElement>('textbox', { name: /session title/i })
      expect(input).toHaveFocus()
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'My Session'.length])
      expect(title).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /My Session/ })).toBeNull()
      expect(input.parentElement).toBe(box)
      expect(input).toHaveClass('absolute', 'inset-0')
      expect(box.querySelector('[data-slot="chat-title-room"]')).toBeNull()

      await user.type(input, '{End} on the first floor')
      expect(box.querySelector('[data-slot="chat-title-room"]')).toHaveTextContent('My Session on the first floor')
    })

    test.each(['{Escape}', '{Enter}'])('%s gives the focus back to the title, which is the same button as before', async (key) => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)
      const title = screen.getByRole('button', { name: /My Session/ })

      await user.click(title)
      await user.keyboard(key)

      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.getByRole('button', { name: /My Session/ })).toBe(title)
      expect(title).toHaveFocus()
    })

    test('leaving the field for another control does not pull the focus back', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)

      await user.click(screen.getByRole('button', { name: /My Session/ }))
      await user.tab()

      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.getByTestId('thread-menu')).toHaveFocus()
    })

    test('blur commits the edit', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)

      await openThreadMenu(user)
      await selectMenuItem(user, 'rename-session')
      const input = await screen.findByRole('textbox', { name: /session title/i }, { timeout: 5000 })
      await user.clear(input)
      await user.type(input, 'Renamed on blur')
      await user.tab()

      expect(mockUpdateConversationTitle).toHaveBeenCalledWith('session-1', 'Renamed on blur')
    })

    test('committing an unchanged or empty title does not rename', async () => {
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" />)

      await openThreadMenu(user)
      await selectMenuItem(user, 'rename-session')
      await screen.findByRole('textbox', { name: /session title/i }, { timeout: 5000 })
      await user.keyboard('{Enter}')

      expect(mockUpdateConversationTitle).not.toHaveBeenCalled()
    })

    test('a name that arrives while the field stands untouched is kept when the field is left', async () => {
      const user = userEvent.setup()
      const { rerender } = render(<ChatToolbar sessionTitle="Wie hoch darf" />)

      await user.click(screen.getByRole('button', { name: /Wie hoch darf/ }))
      rerender(<ChatToolbar sessionTitle="Gebäudehöhe im Bauland" />)
      await user.tab()

      expect(mockUpdateConversationTitle).not.toHaveBeenCalled()
    })

    test('rename is not offered without an active session', async () => {
      mockCurrentSessionId = null
      mockSharingState = SHARED_STATE // keep the menu itself around
      const user = userEvent.setup()
      render(<ChatToolbar sessionTitle="My Session" conversationId="session-1" isCollaborationEnabled />)

      await openThreadMenu(user)

      expect(screen.queryByTestId('rename-session')).not.toBeInTheDocument()
    })
  })
})

const SHARED_STATE: ResourceSharingState = {
  resourceType: 'conversation',
  resourceId: 'session-1',
  visibility: 'private',
  allowedVisibilities: ['private', 'project'],
  myRole: 'owner',
  canManage: true,
  canEscalate: false,
  shared: true,
  entries: [
    {
      person: { userId: 'u-me', name: 'Matthias Bigl', email: null, profilePictureUrl: null },
      role: 'owner',
      reason: 'creator',
      grantedBy: null,
    },
    {
      person: { userId: 'u-anna', name: 'Anna Weber', email: null, profilePictureUrl: null },
      role: 'collaborator',
      reason: 'grant',
      grantedBy: 'u-me',
    },
  ],
}

const sharedAudience = (): HTMLElement[] =>
  screen.queryAllByTestId('chat-audience').filter((press) => press.dataset.visibility !== 'private')

describe('ChatToolbar — sharing surfaces', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsAuthenticated = true
    mockCurrentSessionId = 'session-1'
    mockSharingState = null
    mockBesidePlan = false
  })

  test('shows nothing collaboration-related when the feature is off (default-deny)', () => {
    render(<ChatToolbar sessionTitle="My Session" conversationId="session-1" />)

    expect(mockUseSharing).toHaveBeenCalledWith('conversation', 'session-1', false)
    expect(screen.queryByTestId('participant-strip')).not.toBeInTheDocument()
    expect(sharedAudience()).toEqual([])
    expect(screen.queryByTestId('share-button')).not.toBeInTheDocument()
  })

  test('does not even ask the server without a conversation, or before the chat starts', () => {
    render(<ChatToolbar isCollaborationEnabled conversationId={null} />)
    expect(mockUseSharing).toHaveBeenLastCalledWith('conversation', null, false)

    render(<ChatToolbar isCollaborationEnabled conversationId="session-1" isChatStarted={false} />)
    expect(mockUseSharing).toHaveBeenLastCalledWith('conversation', 'session-1', false)
  })

  test('asks for sharing state once the feature is on and the thread is reachable', () => {
    mockSharingState = SHARED_STATE
    render(<ChatToolbar sessionTitle="My Session" isCollaborationEnabled conversationId="session-1" />)

    expect(mockUseSharing).toHaveBeenCalledWith('conversation', 'session-1', true)
  })

  test('a chat minted here is not asked about until the server has created it', () => {
    resetConversationsOnServer()
    markConversationMinted('session-new')
    const { rerender } = render(
      <ChatToolbar sessionTitle="Neu" isCollaborationEnabled conversationId="session-new" />
    )
    expect(mockUseSharing).toHaveBeenLastCalledWith('conversation', 'session-new', false)

    act(() => markConversationOnServer('session-new'))
    rerender(<ChatToolbar sessionTitle="Neu" isCollaborationEnabled conversationId="session-new" />)
    expect(mockUseSharing).toHaveBeenLastCalledWith('conversation', 'session-new', true)
  })

  test('states who-can-see-this ONCE — the faces, not the faces plus a chip saying the same', () => {
    mockSharingState = SHARED_STATE
    render(
      <ChatToolbar
        sessionTitle="My Session"
        isCollaborationEnabled
        conversationId="session-1"
        currentUserId="u-me"
      />,
    )

    expect(screen.getAllByTestId('participant-strip').length).toBeGreaterThan(0)
    expect(sharedAudience()).toEqual([])
  })

  test('beside a plan on a touch screen „Teilen“ is in the menu at every width, and the audience still names itself', async () => {
    mockSharingState = { ...SHARED_STATE, entries: [SHARED_STATE.entries[0]] }
    mockBesidePlan = true
    const user = userEvent.setup()
    render(
      <ChatToolbar
        sessionTitle="My Session"
        isCollaborationEnabled
        conversationId="session-1"
        currentUserId="u-me"
      />,
    )

    expect(screen.getByTestId('share-open').className).toContain('pointer-coarse:hidden')
    expect(screen.getByTestId('share-open-divider').className).toContain('pointer-coarse:hidden')
    expect(screen.getByTestId('chat-audience-name')).toHaveTextContent('Only you')
    await openThreadMenu(user)
    expect(screen.getByTestId('share-button')).toBeInTheDocument()
  })

  test('„Only you“ and „Project“ are one press of one shape, and each says who reads in a sentence on a click', async () => {
    const user = userEvent.setup()
    const alone = render(<ChatToolbar sessionTitle="My Session" />)
    const shape = screen.getByTestId('chat-audience').className
    alone.unmount()

    mockSharingState = { ...SHARED_STATE, visibility: 'project', entries: [SHARED_STATE.entries[0]] }
    render(<ChatToolbar sessionTitle="My Session" isCollaborationEnabled conversationId="session-1" currentUserId="u-me" />)
    const project = sharedAudience().find((press) => press.closest('[data-status-surface="desktop"]'))
    if (!project) throw new Error('the project audience stands in the header')
    expect(project.className).toBe(shape)
    await user.click(project)
    expect(await screen.findByTestId('chat-audience-statement')).toHaveTextContent('Every member of this project can read and contribute.')
  })

  test('a chat shared with the whole project shows faces too, three and a plus for the rest', () => {
    mockSharingState = { ...SHARED_STATE, visibility: 'project' }
    render(
      <ChatToolbar
        sessionTitle="My Session"
        isCollaborationEnabled
        conversationId="session-1"
        currentUserId="u-me"
      />,
    )

    expect(sharedAudience()).toEqual([])
    expect(screen.getAllByTestId('participant-strip').length).toBeGreaterThan(0)
  })

  test('a solo private thread carries no collaboration furniture at all', async () => {
    mockSharingState = { ...SHARED_STATE, entries: [SHARED_STATE.entries[0]] }
    const user = userEvent.setup()
    render(
      <ChatToolbar
        sessionTitle="My Session"
        isCollaborationEnabled
        conversationId="session-1"
        currentUserId="u-me"
      />,
    )

    expect(screen.queryByTestId('participant-strip')).not.toBeInTheDocument()
    expect(sharedAudience()).toEqual([])
    await openThreadMenu(user)
    expect(screen.getByTestId('share-button')).toBeInTheDocument()
  })

  test('nothing is claimed about access before the server has answered', async () => {
    mockSharingState = null
    const user = userEvent.setup()
    render(<ChatToolbar sessionTitle="My Session" isCollaborationEnabled conversationId="session-1" />)

    expect(sharedAudience()).toEqual([])
    await openThreadMenu(user)
    expect(screen.queryByTestId('share-button')).not.toBeInTheDocument()
  })
})
