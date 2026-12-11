import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { ChatToolbar } from './ChatToolbar'

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }))
vi.mock('@/shared/hooks/use-connection-presence', () => ({ useConnectionPresence: () => 'connected' }))
vi.mock('../store', () => ({ useLayoutStore: (selector: (s: { toggleSessionsPanel: () => void }) => unknown) => selector({ toggleSessionsPanel: vi.fn() }) }))
vi.mock('@/features/chat/store', () => ({
  useChatStore: (selector: (s: unknown) => unknown) =>
    selector({
      currentConversation: { id: 'session-1', messages: [], updatedAt: new Date('2026-11-18T09:00:00Z') },
      updateConversationTitle: vi.fn(),
    }),
}))

vi.mock('@/features/collaboration/hooks/use-sharing', () => ({
  useSharing: () => ({
    state: {
      resourceType: 'conversation',
      resourceId: 'session-1',
      visibility: 'private',
      allowedVisibilities: ['private', 'project'],
      myRole: 'owner',
      canManage: true,
      canEscalate: false,
      shared: false,
      entries: [{ person: { userId: 'u-me', name: 'Matthias Bigl', email: null, profilePictureUrl: null }, role: 'owner', reason: 'creator', grantedBy: null }],
    },
    loading: false,
    loadError: false,
  }),
  useShareCandidates: () => ({ candidates: [], loading: false, error: false, reload: vi.fn() }),
}))

const CONTAINER_PX: Record<string, number> = { xs: 320, sm: 384, md: 448, lg: 512, xl: 576 }
const COLUMN_BESIDE_A_DOCUMENT_PX = 301

function chatColumnNarrowerThan(element: Element | null, utility: string): number {
  for (const name of element?.classList ?? []) {
    const fold = /^(?:[\w-]+:)?@max-(\w+)\/chat:(.+)$/.exec(name)
    if (fold && fold[2] === utility) return CONTAINER_PX[fold[1]] ?? 0
  }
  return 0
}

describe('what the header says about the chat', () => {
  test('the date of the last change stands beside the title', () => {
    render(<ChatToolbar sessionTitle="My Session" />)

    expect(screen.getByTestId('chat-changed-on')).toHaveTextContent(/^Changed .*2026$/)
  })

  test('a chat nobody else can reach says „Only you“, and the sentence behind it on a click', async () => {
    const user = userEvent.setup()
    render(<ChatToolbar sessionTitle="My Session" />)

    await user.click(screen.getByTestId('chat-only-you'))

    expect(screen.getByTestId('chat-only-you')).toHaveTextContent('Only you')
    expect(await screen.findByTestId('chat-only-you-statement')).toHaveTextContent('Only you see this chat until you share it.')
  })

  test('in the 301px chat column beside a document the date has a line of its own and „Only you“ and „Share“ are their glyphs, so nothing runs under anything', () => {
    render(<ChatToolbar sessionTitle="Stellplatznachweis Tiefgarage" isCollaborationEnabled conversationId="session-1" currentUserId="u-me" />)

    const changedOn = screen.getByTestId('chat-changed-on')
    expect(chatColumnNarrowerThan(changedOn, 'absolute')).toBeGreaterThan(COLUMN_BESIDE_A_DOCUMENT_PX)
    expect(chatColumnNarrowerThan(changedOn, 'top-full')).toBeGreaterThan(COLUMN_BESIDE_A_DOCUMENT_PX)
    expect(chatColumnNarrowerThan(changedOn.closest('header'), 'pb-7')).toBe(chatColumnNarrowerThan(changedOn, 'absolute'))

    expect(chatColumnNarrowerThan(screen.getByTestId('chat-only-you-name'), 'sr-only')).toBeGreaterThan(COLUMN_BESIDE_A_DOCUMENT_PX)
    expect(screen.getByRole('button', { name: 'Only you' })).toBe(screen.getByTestId('chat-only-you'))
    expect(chatColumnNarrowerThan(screen.getByTestId('share-open-name'), 'sr-only')).toBe(
      chatColumnNarrowerThan(screen.getByTestId('chat-only-you-name'), 'sr-only'),
    )
    expect(screen.getByRole('button', { name: 'Share' })).toBe(screen.getByTestId('share-open'))
    expect(chatColumnNarrowerThan(document.querySelector('[data-slot="chat-header-thread"]'), 'max-w-[calc(100%-8rem)]')).toBe(
      chatColumnNarrowerThan(screen.getByTestId('chat-only-you-name'), 'sr-only'),
    )
  })

  test('the menu deletes the chat, after the question', async () => {
    const user = userEvent.setup()
    const onDeleteSession = vi.fn()
    render(<ChatToolbar sessionTitle="My Session" onDeleteSession={onDeleteSession} />)

    await user.click(screen.getByTestId('thread-menu'))
    await user.click(await screen.findByTestId('delete-session'))
    expect(onDeleteSession).not.toHaveBeenCalled()
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /delete/i }))

    expect(onDeleteSession).toHaveBeenCalledWith('session-1')
  })
})
