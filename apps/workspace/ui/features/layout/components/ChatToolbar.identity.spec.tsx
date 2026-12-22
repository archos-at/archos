import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { ChatToolbar } from './ChatToolbar'

const chat = vi.hoisted(() => ({ shared: false }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }))
vi.mock('@/shared/hooks/use-connection-presence', () => ({ useConnectionPresence: () => 'connected' }))
vi.mock('../store', () => ({ useLayoutStore: (selector: (s: { toggleSessionsPanel: () => void }) => unknown) => selector({ toggleSessionsPanel: vi.fn() }) }))
vi.mock('@/features/chat/store', () => ({
  useChatStore: (selector: (s: unknown) => unknown) =>
    selector({
      currentConversation: { id: 'session-1', messages: [], shared: chat.shared, updatedAt: new Date('2026-11-18T09:00:00Z') },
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
const COLUMN_AT_ITS_NARROWEST_PX = 280
const REM_PX = 16
const GUTTER_PX = 16
const BESIDE_THE_TITLE_ON_TOUCH_PX = 6 + 2 + 10 + 8 + 44

function chatColumnNarrowerThan(element: Element | null, utility: string): number {
  for (const name of element?.classList ?? []) {
    const fold = /^(?:[\w-]+:)?@max-(\w+)\/chat:(.+)$/.exec(name)
    if (fold && fold[2] === utility) return CONTAINER_PX[fold[1]] ?? 0
  }
  return 0
}

function remsAtTheFold(element: Element | null, utility: RegExp): number {
  for (const name of element?.classList ?? []) {
    const fold = /^(?:[\w-]+:)?@max-\w+\/chat:(.+)$/.exec(name)
    const rems = fold ? utility.exec(fold[1]) : null
    if (rems) return Number(rems[1])
  }
  return Number.NaN
}

describe('what the header says about the chat', () => {
  test('the date of the last change stands beside the title', () => {
    render(<ChatToolbar sessionTitle="My Session" />)

    expect(screen.getByTestId('chat-changed-on')).toHaveTextContent(/^Changed .*2026$/)
  })

  test('a chat nobody else can reach says „Only you“, and the sentence behind it on a click', async () => {
    const user = userEvent.setup()
    render(<ChatToolbar sessionTitle="My Session" />)

    await user.click(screen.getByTestId('chat-audience'))

    expect(screen.getByTestId('chat-audience')).toHaveTextContent('Only you')
    expect(screen.getByTestId('chat-audience')).toHaveAttribute('data-visibility', 'private')
    expect(await screen.findByTestId('chat-audience-statement')).toHaveTextContent('Only you see this chat until you share it.')
  })

  test('a chat shared before the office lost collaboration never says „Only you“ to the people in it', () => {
    chat.shared = true
    try {
      render(<ChatToolbar sessionTitle="My Session" />)
      expect(screen.queryByTestId('chat-audience')).not.toBeInTheDocument()
    } finally {
      chat.shared = false
    }
  })

  test('in the 301px chat column beside a document the date gives way, „Only you“ is its lock and Share waits behind ⋯, so nothing runs under anything', async () => {
    const user = userEvent.setup()
    render(<ChatToolbar sessionTitle="Stellplatznachweis Tiefgarage" isCollaborationEnabled conversationId="session-1" currentUserId="u-me" />)

    const changedOn = screen.getByTestId('chat-changed-on')
    expect(chatColumnNarrowerThan(changedOn, 'hidden')).toBeGreaterThan(COLUMN_BESIDE_A_DOCUMENT_PX)
    expect(changedOn.closest('header')?.className ?? '').not.toMatch(/@max-\w+\/chat:pb-/)

    const narrow = chatColumnNarrowerThan(screen.getByTestId('chat-audience-name'), 'sr-only')
    expect(narrow).toBeGreaterThan(COLUMN_BESIDE_A_DOCUMENT_PX)
    expect(screen.getByRole('button', { name: 'Only you' })).toBe(screen.getByTestId('chat-audience'))
    expect(chatColumnNarrowerThan(screen.getByTestId('share-open'), 'hidden')).toBe(narrow)
    expect(chatColumnNarrowerThan(screen.getByTestId('share-open-divider'), 'hidden')).toBe(narrow)

    screen.getByTestId('share-open').style.display = 'none'
    await user.click(screen.getByTestId('thread-menu'))
    expect(await screen.findByTestId('share-button')).not.toHaveClass('sm:hidden')
  })

  test('the menu leaves Share to the header while the header shows it', async () => {
    const user = userEvent.setup()
    render(<ChatToolbar sessionTitle="Stellplatznachweis Tiefgarage" isCollaborationEnabled conversationId="session-1" currentUserId="u-me" />)

    await user.click(screen.getByTestId('thread-menu'))
    expect(await screen.findByTestId('share-button')).toHaveClass('sm:hidden')
  })

  test('at 280px with touch the title keeps at least 4rem: its pill keeps a floor that fits under the room it leaves for who can read, and the unseen „temporary“ mark gives its room back', () => {
    render(<ChatToolbar sessionTitle="Lage und Größe von Zimmer 1.05" isCollaborationEnabled conversationId="session-1" currentUserId="u-me" />)

    const pill = document.querySelector('[data-slot="chat-header-thread"]')
    const narrow = chatColumnNarrowerThan(screen.getByTestId('chat-audience-name'), 'sr-only')
    const reservedRem = remsAtTheFold(pill, /^max-w-\[calc\(100%-([\d.]+)rem\)\]$/)
    const floorRem = remsAtTheFold(pill, /^min-w-\[([\d.]+)rem\]$/)
    expect(narrow).toBeGreaterThan(COLUMN_AT_ITS_NARROWEST_PX)
    expect(chatColumnNarrowerThan(pill, `min-w-[${floorRem}rem]`)).toBe(narrow)
    expect(COLUMN_AT_ITS_NARROWEST_PX - 2 * GUTTER_PX - reservedRem * REM_PX).toBeGreaterThanOrEqual(floorRem * REM_PX)
    expect(floorRem * REM_PX - BESIDE_THE_TITLE_ON_TOUCH_PX).toBeGreaterThanOrEqual(4 * REM_PX)
    expect(chatColumnNarrowerThan(screen.getByTestId('chat-title-temporary'), 'hidden')).toBe(narrow)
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
