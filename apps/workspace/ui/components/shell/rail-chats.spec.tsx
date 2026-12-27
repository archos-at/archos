import { fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { railActivePillId } from './app-sidebar'
import { RailChatList, RECENT_CHATS_COLLAPSED_STORAGE_KEY, type RailChat, type RailChats } from './rail-chats'

const chats = (over: Partial<RailChats> = {}): RailChats => ({
  items: [{ id: 'c1', title: 'Stellplatznachweis', href: '/app/projects/p1/chat?session=c1', current: false }],
  allHref: '/app/projects/p1/chat',
  ...over,
})

describe('RailChatList — the menu at each chat', () => {
  test('renames the chat in place, and keeps the old name on Escape', async () => {
    const onRename = vi.fn()
    const user = userEvent.setup()
    render(<RailChatList chats={chats({ onRename })} />)

    await user.click(screen.getByTestId('rail-chat-menu'))
    await user.click(await screen.findByTestId('rail-chat-rename'))
    const input = await screen.findByTestId('rail-chat-rename-input')
    await user.clear(input)
    await user.type(input, 'Garage{Enter}')

    expect(onRename).toHaveBeenCalledWith('c1', 'Garage')

    await user.click(screen.getByTestId('rail-chat-menu'))
    await user.click(await screen.findByTestId('rail-chat-rename'))
    await user.type(await screen.findByTestId('rail-chat-rename-input'), 'x{Escape}')

    expect(onRename).toHaveBeenCalledTimes(1)
  })

  test('renaming by keyboard ends on the chat, and leaving the field by pointer keeps the new place', async () => {
    const user = userEvent.setup()
    render(
      <>
        <RailChatList chats={chats({ onRename: vi.fn() })} />
        <button type="button">elsewhere</button>
      </>,
    )
    const rename = async () => {
      await user.click(screen.getByTestId('rail-chat-menu'))
      await user.click(await screen.findByTestId('rail-chat-rename'))
      return screen.findByTestId('rail-chat-rename-input')
    }
    const row = () => document.querySelector('[data-chat-id="c1"] a')

    for (const key of ['{Enter}', '{Escape}']) {
      await user.type(await rename(), key)
      expect(row()).toHaveFocus()
    }

    await rename()
    await user.click(screen.getByRole('button', { name: 'elsewhere' }))
    expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus()
  })

  test('a name that arrives while the field stands untouched is kept', async () => {
    const onRename = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<RailChatList chats={chats({ onRename })} />)
    await user.click(screen.getByTestId('rail-chat-menu'))
    await user.click(await screen.findByTestId('rail-chat-rename'))
    const [chat] = chats().items

    rerender(<RailChatList chats={chats({ onRename, items: [{ ...chat, title: 'Stellplätze Wien' }] })} />)
    await user.type(await screen.findByTestId('rail-chat-rename-input'), '{Enter}')

    expect(onRename).not.toHaveBeenCalled()
  })

  test('a chat that is still answering can be neither renamed nor deleted', async () => {
    const onRename = vi.fn()
    const onDelete = vi.fn()
    const user = userEvent.setup()
    const busy = chats({ onRename, onDelete })
    busy.items[0]!.activity = 'working'
    render(<RailChatList chats={busy} />)

    await user.click(screen.getByTestId('rail-chat-menu'))

    expect(await screen.findByTestId('rail-chat-rename')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('rail-chat-delete')).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('RailChatList — a chat on its way to a name, and a list on its way from the server', () => {
  const provisional = (over: Partial<RailChats['items'][number]> = {}): RailChats =>
    chats({ items: [{ id: 'c1', title: 'Wie viele Stellplätze', provisional: true, href: '/app/personal/chat?session=c1', current: true, ...over }] })

  test('a first line that settles without a name keeps its element: only the ink changes, nothing blinks', () => {
    const { rerender } = render(<RailChatList chats={provisional()} />)
    const before = screen.getByText('Wie viele Stellplätze')
    rerender(<RailChatList chats={provisional({ provisional: false })} />)
    const after = screen.getByText('Wie viele Stellplätze')
    expect(after).toBe(before)
    expect(after).not.toHaveAttribute('data-provisional')
    expect(after).not.toHaveClass('text-subtle')
  })

  test('a first message without words shows a short pending title, named for screen readers', () => {
    render(<RailChatList chats={provisional({ title: '' })} />)
    expect(screen.getByTestId('rail-chat-title-pending').querySelector('[data-slot="skeleton"]')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New chat' })).toBeInTheDocument()
  })

  test('while the side’s first listing loads, skeleton rows fill up to three, even before any chat', () => {
    const { rerender } = render(<RailChatList chats={chats({ items: [], loading: true })} />)
    expect(screen.getByRole('list', { name: 'Recent chats' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByTestId('rail-chat-pending')).toHaveLength(3)

    rerender(<RailChatList chats={chats({ loading: true })} />)
    expect(screen.getAllByTestId('rail-chat-pending')).toHaveLength(2)

    rerender(<RailChatList chats={chats()} />)
    expect(screen.queryByTestId('rail-chat-pending')).toBeNull()
  })

  test('nothing to list and nothing loading: no section at all', () => {
    const { container } = render(<RailChatList chats={chats({ items: [] })} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('RailChatList — the open chat’s sheet', () => {
  test('is the list’s own, so it never slides in from the sections across the scroll box that clips it', () => {
    render(<RailChatList chats={chats({ items: [{ ...chats().items[0]!, current: true }] })} />)
    const pill = screen.getByRole('link', { name: 'Stellplatznachweis' }).querySelector('[data-slot="rail-active-pill"]')!
    const sections = [railActivePillId(false, 'personal'), railActivePillId(false, 'project'), railActivePillId(true, 'personal'), railActivePillId(true, 'project')]
    expect(pill.getAttribute('data-pill-id')).toBeTruthy()
    expect(sections).not.toContain(pill.getAttribute('data-pill-id'))
  })
})

describe('RailChatList — quiet, and never moving under the hand', () => {
  const row = (id: string, over: Partial<RailChat> = {}): RailChat => ({ id, title: `Chat ${id}`, href: `/app/personal/chat?session=${id}`, current: false, ...over })
  const shown = () => screen.getAllByRole('listitem').map((item) => item.dataset.chatId)
  const list = () => screen.getByTestId('rail-chats')

  test('„All chats“ always follows the last chat, however few there are, and never scrolls away with them', () => {
    render(<RailChatList chats={chats({ items: [row('a')] })} />)
    const all = screen.getByRole('link', { name: 'All chats' })
    expect(all).toHaveAttribute('href', '/app/projects/p1/chat')
    expect(list().compareDocumentPosition(all)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  test('a chat that starts to wait goes to the top at once, but holds its place while the mouse is in the list', () => {
    const before = chats({ items: [row('a'), row('b')] })
    const after = chats({ items: [row('b', { activity: 'waiting' }), row('a')] })
    const { rerender } = render(<RailChatList chats={before} />)

    fireEvent.pointerEnter(list(), { pointerType: 'mouse' })
    rerender(<RailChatList chats={after} />)
    expect(shown()).toEqual(['a', 'b'])
    expect(document.querySelector('[data-chat-id="b"] [data-slot="your-turn-dot"]')).toBeInTheDocument()

    fireEvent.pointerLeave(list(), { pointerType: 'mouse' })
    expect(shown()).toEqual(['b', 'a'])
  })

  test('a finger resting on the list holds nothing', () => {
    const { rerender } = render(<RailChatList chats={chats({ items: [row('a'), row('b')] })} />)
    fireEvent.pointerEnter(list(), { pointerType: 'touch' })
    rerender(<RailChatList chats={chats({ items: [row('b'), row('a')] })} />)
    expect(shown()).toEqual(['b', 'a'])
  })

  test('the ring stands still in the open chat, where the page already shows the answer being written', () => {
    render(<RailChatList chats={chats({ items: [row('a', { activity: 'working', current: true }), row('b', { activity: 'working' })] })} />)
    const ring = (id: string) => document.querySelector(`[data-chat-id="${id}"] [data-slot="chat-working-ring"]`)
    expect(ring('a')).not.toHaveClass('animate-spin')
    expect(ring('b')).toHaveClass('animate-spin', 'motion-reduce:animate-none')
  })

  test('a name says on hover what the list leaves out: all of it, its state and when it was last touched', async () => {
    const title = 'Stellplatzverpflichtung nach der Wiener Bauordnung für die Tiefgarage'
    const lastAt = new Date(Date.now() - 3 * 60 * 60_000).toISOString()
    render(<RailChatList chats={chats({ items: [row('a', { title, activity: 'waiting', lastAt })] })} />)
    await userEvent.setup().hover(screen.getByRole('link', { name: new RegExp(title) }))
    const peek = await screen.findByRole('tooltip')
    expect(peek).toHaveTextContent(title)
    expect(peek).toHaveTextContent('Waiting for your answer')
    expect(peek).toHaveTextContent(/3 hours ago/)
  })

  test('folded away, the heading still says how many wait, and nothing when none does', async () => {
    window.localStorage.setItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY, '1')
    const heading = () => screen.getByTestId('rail-chats-toggle')
    const { rerender } = render(<RailChatList chats={chats({ items: [row('a', { activity: 'waiting' }), row('b', { activity: 'failed' }), row('c', { activity: 'answered' })] })} />)
    expect(await within(heading()).findByTestId('rail-chats-folded-news')).toHaveTextContent('2 chats are waiting for you')
    rerender(<RailChatList chats={chats({ items: [row('c', { activity: 'answered' })] })} />)
    expect(within(heading()).queryByTestId('rail-chats-folded-news')).toBeNull()
    window.localStorage.removeItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY)
  })
})
