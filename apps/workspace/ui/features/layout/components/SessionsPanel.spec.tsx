import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'
import { PRODUCT_NAME } from '@/lib/brand'
import { SessionsPanel } from './SessionsPanel'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { LayoutStore } from '../types'
import { useLayoutStore } from '../store'
import { rowOf, setupChatStoreMock } from './sessions-panel.fixtures'

const mockSetSessionsPanelOpen = vi.fn()

vi.mock('../store', () => ({
  useLayoutStore: vi.fn((selector?: StoreSelector<LayoutStore>) => {
    const state: DeepPartial<LayoutStore> = {
      isSessionsPanelOpen: true,
      setSessionsPanelOpen: mockSetSessionsPanelOpen,
    }
    return selector ? selector(asStoreState<LayoutStore>(state)) : state
  }),
}))

vi.mock('@/features/chat/store', () => ({
  useChatStore: vi.fn(),
}))

vi.mock('./DeleteConfirmationModal', () => ({
  DeleteConfirmationModal: ({
    open,
    onConfirm,
    onOpenChange,
  }: {
    open: boolean
    onConfirm: () => void
    onOpenChange: (open: boolean) => void
  }) =>
    open ? (
      <div data-testid="delete-modal">
        <button onClick={onConfirm}>Confirm Delete</button>
        <button onClick={() => onOpenChange(false)}>Cancel</button>
      </div>
    ) : null,
}))

describe('SessionsPanel', () => {
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  const mockSessions = [
    { id: 'session-1', title: 'First Session', date: today },
    { id: 'session-2', title: 'Second Session', date: yesterday },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    setupChatStoreMock()

    vi.mocked(useLayoutStore).mockImplementation((selector?: StoreSelector<LayoutStore>) => {
      const state: DeepPartial<LayoutStore> = {
        isSessionsPanelOpen: true,
        setSessionsPanelOpen: mockSetSessionsPanelOpen,
      }
      return selector ? selector(asStoreState<LayoutStore>(state)) : state
    })
  })

  test('renders session list grouped by date', () => {
    render(<SessionsPanel sessions={mockSessions} />)

    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByText('Yesterday')).toBeInTheDocument()
    expect(screen.getByText('First Session')).toBeInTheDocument()
    expect(screen.getByText('Second Session')).toBeInTheDocument()
  })

  test('shows empty state when no sessions', () => {
    render(<SessionsPanel sessions={[]} />)

    expect(screen.getByText('No chats yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /start a new chat/i })).toHaveLength(1)
  })

  test('hides search and delete-all when there is nothing to search or delete', () => {
    render(<SessionsPanel sessions={[]} />)

    expect(screen.queryByRole('textbox', { name: /search chats/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /delete all chats in this project/i })
    ).not.toBeInTheDocument()
  })

  test('shows the search-specific empty state, quoting the query, when nothing matches', async () => {
    const user = userEvent.setup()
    render(<SessionsPanel sessions={mockSessions} />)

    await user.type(screen.getByRole('textbox', { name: /search chats/i }), 'zzzzz')

    expect(await screen.findByText('No matching chats')).toBeInTheDocument()
    expect(screen.getByText(/zzzzz/)).toBeInTheDocument()
  })

  test('reports how much of the list the query is hiding', async () => {
    const user = userEvent.setup()
    render(<SessionsPanel sessions={mockSessions} />)

    await user.type(screen.getByRole('textbox', { name: /search chats/i }), 'First')

    expect(await screen.findByText(/^1 of 2 chats/)).toBeInTheDocument()
  })

  test('clearing the search restores the full list', async () => {
    const user = userEvent.setup()
    render(<SessionsPanel sessions={mockSessions} />)

    const search = screen.getByRole('textbox', { name: /search chats/i })
    await user.type(search, 'First')
    expect(screen.queryByText('Second Session')).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: /clear search/i })[0])

    expect(screen.getByText('Second Session')).toBeInTheDocument()
    expect(search).toHaveValue('')
  })

  test('finds an untitled chat by the placeholder the user actually sees', async () => {
    const user = userEvent.setup()
    render(<SessionsPanel sessions={[{ id: 'blank', title: '', date: today }]} />)

    await user.type(screen.getByRole('textbox', { name: /search chats/i }), 'untitled')

    expect(screen.getByRole('button', { name: /chat: untitled chat/i })).toBeInTheDocument()
  })

  test('lists a chat the reader may no longer read under a neutral title, with no way to rename it (ADR-0088)', async () => {
    const user = userEvent.setup()
    render(
      <SessionsPanel
        sessions={[...mockSessions, { id: 'session-locked', title: '', date: today, contentLocked: true }]}
      />
    )

    const locked = screen.getByRole('button', { name: /chat: shared chat/i })
    expect(locked).toBeInTheDocument()
    expect(screen.queryByText(/untitled/i)).toBeNull()

    await user.hover(locked)
    expect(screen.getByRole('button', { name: /delete chat/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /rename chat/i })).toBeNull()
  })

  test('marks a temporary chat quietly and says it in the row’s name; other rows carry no mark (ADR-0180)', () => {
    render(
      <SessionsPanel sessions={[...mockSessions, { id: 'session-temp', title: 'Scratch', date: today, temporary: true }]} />
    )

    const temporary = screen.getByRole('button', {
      name: 'Chat: Scratch (temporary chat, nothing from it is kept)',
    })
    const marks = screen.getAllByTestId('session-temporary-mark')
    expect(marks).toHaveLength(1)
    expect(rowOf(temporary)).toContainElement(marks[0])
    expect(marks[0]).toHaveAttribute('title', 'Temporary chat: nothing from it is kept.')
    expect(marks[0].querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'Chat: First Session' })).toBeInTheDocument()
  })

  describe('a finger has no hover: rename and delete get a visible way in', () => {
    test('the menu deletes through the same confirmation as the hover button', async () => {
      const user = userEvent.setup()
      render(<SessionsPanel sessions={mockSessions} />)

      await user.click(screen.getAllByTestId('session-row-menu')[0]!)
      const item = await screen.findByRole('menuitem', { name: /delete chat/i })
      await user.hover(item)
      await user.click(item)

      expect(await screen.findByTestId('delete-modal')).toBeInTheDocument()
    })

    test('a chat the reader may no longer read offers delete, not rename, in the menu', async () => {
      const user = userEvent.setup()
      render(
        <SessionsPanel
          sessions={[{ id: 'session-locked', title: '', date: today, contentLocked: true }]}
        />
      )

      await user.click(screen.getByTestId('session-row-menu'))

      expect(await screen.findByRole('menuitem', { name: /delete chat/i })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: /rename chat/i })).toBeNull()
    })
  })

  test('drops a stale query when the panel closes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SessionsPanel sessions={mockSessions} />)

    await user.type(screen.getByRole('textbox', { name: /search chats/i }), 'First')
    expect(screen.queryByText('Second Session')).not.toBeInTheDocument()

    vi.mocked(useLayoutStore).mockImplementation((selector?: StoreSelector<LayoutStore>) => {
      const state: DeepPartial<LayoutStore> = {
        isSessionsPanelOpen: false,
        setSessionsPanelOpen: mockSetSessionsPanelOpen,
      }
      return selector ? selector(asStoreState<LayoutStore>(state)) : state
    })
    rerender(<SessionsPanel sessions={[...mockSessions]} />)

    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: /search chats/i })).not.toBeInTheDocument()
    })

    vi.mocked(useLayoutStore).mockImplementation((selector?: StoreSelector<LayoutStore>) => {
      const state: DeepPartial<LayoutStore> = {
        isSessionsPanelOpen: true,
        setSessionsPanelOpen: mockSetSessionsPanelOpen,
      }
      return selector ? selector(asStoreState<LayoutStore>(state)) : state
    })
    rerender(<SessionsPanel sessions={[...mockSessions]} />)
    expect(screen.getByRole('textbox', { name: /search chats/i })).toHaveValue('')
    expect(screen.getByText('Second Session')).toBeInTheDocument()
  })

  test('a name that arrives while a chat’s name field stands untouched is kept', async () => {
    const user = userEvent.setup()
    const onRenameSession = vi.fn()
    const named = (title: string) => (
      <SessionsPanel sessions={[{ id: 'session-1', title, date: today }]} onRenameSession={onRenameSession} />
    )
    const { rerender } = render(named('Wie hoch darf'))
    await user.click(screen.getByTestId('session-row-menu'))
    await user.click(await screen.findByRole('menuitem', { name: 'Rename chat' }))
    const field = await screen.findByRole('textbox', { name: 'Edit chat title' })

    rerender(named('Gebäudehöhe im Bauland'))
    await user.type(field, '{Enter}')

    expect(onRenameSession).not.toHaveBeenCalled()
  })

  test('a chat that holds a past deep research report keeps its mark and the filter that finds it', async () => {
    render(
      <SessionsPanel
        sessions={[
          { id: 'session-report', title: 'Completed Report', date: new Date(), hasCompletedReport: true },
          { id: 'session-plain', title: 'Plain chat', date: new Date() },
        ]}
      />
    )

    expect(within(screen.getByRole('button', { name: /Chat: Completed Report/ })).getByText('Deep Research')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Chat: Plain chat/ })).queryByText('Deep Research')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Filter history')).toBeInTheDocument()
  })

  test('a chat the agent started is marked, left out of „Chats“, and found under its own filter (KAN-91)', async () => {
    const user = userEvent.setup()
    render(
      <SessionsPanel
        sessions={[
          { id: 'task', title: 'Aufgabe: Wochencheck', date: new Date(), startedByAgent: true },
          { id: 'own', title: 'My question', date: new Date() },
        ]}
      />
    )
    const chat = (name: RegExp) => screen.queryByRole('button', { name })
    expect(within(chat(/Chat: Aufgabe/)!).getByText(`By ${PRODUCT_NAME}`)).toBeInTheDocument()
    expect(within(chat(/Chat: My question/)!).queryByText(`By ${PRODUCT_NAME}`)).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Deep Research/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Chats' }))
    await waitFor(() => expect(chat(/Chat: Aufgabe/)).not.toBeInTheDocument())
    expect(chat(/Chat: My question/)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: new RegExp(`By ${PRODUCT_NAME}`) }))
    await waitFor(() => expect(chat(/Chat: My question/)).not.toBeInTheDocument())
    expect(chat(/Chat: Aufgabe/)).toBeInTheDocument()
  })
})

describe('searching what was said', () => {
  const sessions = [
    { id: 's1', title: 'Stiegenhaus', date: new Date() },
    { id: 's2', title: 'Fassade', date: new Date() },
  ]
  const answers = (response: () => Promise<Response>) => vi.spyOn(globalThis, 'fetch').mockImplementation(response)
  const found = (hits: unknown[]) => async () => Response.json({ sections: { conversation: { hits, total: hits.length } } })

  beforeEach(() => setupChatStoreMock())
  afterEach(() => vi.restoreAllMocks())

  test('finds a chat by its messages, quotes the place and opens it there', async () => {
    const asked = answers(found([{ kind: 'conversation', id: 's1', excerpt: 'Die Parapethöhe beträgt 85 cm.', messageId: 'm7' }]))
    const onSelectSession = vi.fn()
    render(<SessionsPanel sessions={sessions} projectId="p1" onSelectSession={onSelectSession} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Search chats and messages' }), 'Parapet')

    expect(await screen.findByTestId('session-excerpt')).toHaveTextContent('Die Parapethöhe beträgt 85 cm.')
    expect(screen.queryByText('Fassade')).not.toBeInTheDocument()
    expect(String(asked.mock.calls[0]?.[0])).toContain('projectId=p1')
    await userEvent.click(screen.getByRole('button', { name: /Stiegenhaus$/ }))
    expect(onSelectSession).toHaveBeenCalledWith('s1', 'm7')
  })

  test('does not say nothing was found before the messages were searched', async () => {
    let answer: (response: Response) => void = () => {}
    answers(() => new Promise((resolve) => (answer = resolve)))
    render(<SessionsPanel sessions={sessions} projectId="p1" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Search chats and messages' }), 'Parapet')
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
    expect(screen.getByText('Searching the messages…')).toBeInTheDocument()
    expect(screen.queryByText('No matching chats')).not.toBeInTheDocument()
    answer(await found([])())
    expect(await screen.findByText('No matching chats')).toBeInTheDocument()
  })

  test('says so when only the titles could be searched', async () => {
    answers(async () => new Response(null, { status: 500 }))
    render(<SessionsPanel sessions={sessions} projectId="p1" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Search chats and messages' }), 'Fassade')
    expect(await screen.findByText(/^1 of 2 chats, titles only/)).toBeInTheDocument()
  })
})
