import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useArrivingText, useEarlyText, useNewChatPending } from '@/features/layout/hooks/use-arriving-text'
import { useChatStore } from '../store'
import { restoreKeptText, storeKeptText, useWaitingText } from '../waiting-text'
import { GIVES_UP_AFTER_MS, WaitingTextField } from './WaitingTextField'

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))

let pathname = '/app/projects/p1/files'
let search = new URLSearchParams()
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => pathname,
  useSearchParams: () => search,
}))

function Composer({ conversationId, readOnly = false }: { conversationId?: string; readOnly?: boolean }): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const pending = useNewChatPending()
  const { typedEarly, keepEarly } = useEarlyText()
  useEffect(() => {
    if (typedEarly.current !== null) return
    setMessage(conversationId ? useChatStore.getState().getComposerDraft(conversationId) : '')
  }, [conversationId, typedEarly])
  const write = useCallback(
    (text: string) => {
      setMessage(text)
      keepEarly(pending ? text : '')
      if (!pending && conversationId) useChatStore.getState().setComposerDraft(conversationId, text)
    },
    [pending, keepEarly, conversationId]
  )
  useArrivingText(
    { textareaRef: ref, canWrite: !readOnly, refusesText: readOnly, conversationId, message, write },
    typedEarly,
    pending
  )
  return <textarea data-testid="composer" ref={ref} value={message} disabled={readOnly} onChange={(event) => write(event.target.value)} />
}

const shortcut = vi.fn()
const onShortcut = (event: KeyboardEvent): void => shortcut(event.key)

const LINKS = {
  'New chat': '/app/projects/p1/chat?new=1',
  'Second chat': '/app/projects/p1/chat?session=c2',
  Files: '/app/projects/p1/files',
}

const page = (composer: JSX.Element | null): JSX.Element => (
  <>
    {Object.entries(LINKS).map(([name, href]) => (
      <a key={name} href={href} onClick={(event) => event.preventDefault()}>
        {name}
      </a>
    ))}
    <WaitingTextField />
    {composer}
  </>
)

const go = (path: string, query = ''): void => {
  pathname = path
  search = new URLSearchParams(query)
}

beforeEach(() => {
  go('/app/projects/p1/files')
  shortcut.mockReset()
  window.removeEventListener('keydown', onShortcut)
  window.addEventListener('keydown', onShortcut)
  useChatStore.setState({ draftsStarted: 0, composerDrafts: {}, serverSides: {}, linkAsks: {}, conversations: [] })
  useWaitingText.setState({ onItsWay: null, kept: [] })
})

describe('text typed while a chat is on its way', () => {
  test('arrives in the new chat whole, the first key included, and no key acts as a shortcut', async () => {
    const user = userEvent.setup()
    const view = render(page(null))
    await user.click(screen.getByRole('link', { name: 'New chat' }))
    await user.keyboard('?gibt es')
    expect(shortcut).not.toHaveBeenCalledWith('?')

    go('/app/projects/p1/chat', 'new=1')
    view.rerender(page(<Composer />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    await user.keyboard(' Pläne')

    act(() => useChatStore.setState({ draftsStarted: 1 }))
    expect(screen.getByTestId('composer')).toHaveValue('?gibt es Pläne')
    expect(screen.getByTestId('composer')).toHaveFocus()
    await user.keyboard('?')
    expect(screen.getByTestId('composer')).toHaveValue('?gibt es Pläne?')
  })

  test('joins the draft the opened chat already has', async () => {
    const user = userEvent.setup()
    useChatStore.setState({ composerDrafts: { c2: 'Mein Entwurf' } })
    const view = render(page(null))
    await user.click(screen.getByRole('link', { name: 'Second chat' }))
    await user.keyboard('und mehr')
    go('/app/projects/p1/chat', 'session=c2')
    view.rerender(page(<Composer conversationId="c1" />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    view.rerender(page(<Composer conversationId="c2" />))
    expect(screen.getByTestId('composer')).toHaveValue('Mein Entwurf\n\nund mehr')
  })

  test('leaves the draft of the chat it was typed from behind', async () => {
    const user = userEvent.setup()
    go('/app/projects/p1/chat', 'session=c1')
    useChatStore.setState({ composerDrafts: { c1: 'Alt' } })
    const view = render(page(<Composer conversationId="c1" />))
    expect(screen.getByTestId('composer')).toHaveValue('Alt')
    await user.click(screen.getByRole('link', { name: 'New chat' }))
    await user.keyboard('Neu')
    useChatStore.setState({ draftsStarted: 1 })
    view.rerender(page(<Composer />))
    expect(screen.getByTestId('composer')).toHaveValue('Neu')
    expect(useChatStore.getState().composerDrafts.c1).toBe('Alt')
  })

  test('a chat opened from the keyboard without typing leaves the focus on its link', async () => {
    const user = userEvent.setup()
    const view = render(page(null))
    screen.getByRole('link', { name: 'Second chat' }).focus()
    await user.keyboard('{Enter}')
    go('/app/projects/p1/chat', 'session=c2')
    view.rerender(page(<Composer conversationId="c2" />))
    expect(screen.getByRole('link', { name: 'Second chat' })).toHaveFocus()
  })

  test('a link that leads elsewhere takes no text: its keys stay shortcuts', async () => {
    const user = userEvent.setup()
    render(page(null))
    await user.click(screen.getByRole('link', { name: 'New chat' }))
    await user.click(screen.getByRole('link', { name: 'Files' }))
    await user.keyboard('g')
    expect(shortcut).toHaveBeenCalledWith('g')
  })

  test('text typed into the field before the new chat starts goes along into it', () => {
    go('/app/projects/p1/chat', 'new=1')
    render(page(<Composer />))
    fireEvent.change(screen.getByTestId('composer'), { target: { value: 'Früh getippt' } })
    act(() => useChatStore.setState({ draftsStarted: 1 }))
    expect(screen.getByTestId('composer')).toHaveValue('Früh getippt')
  })
})

describe('a chat that takes no text or does not come', () => {
  const kept = (): string[] => useWaitingText.getState().kept.map((entry) => entry.text)
  const typeFor = async (link: keyof typeof LINKS, text: string): Promise<ReturnType<typeof render>> => {
    const user = userEvent.setup()
    const view = render(page(null))
    await user.click(screen.getByRole('link', { name: link }))
    if (text) await user.keyboard(text)
    return view
  }
  const keysAreShortcutsAgain = (): void => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'g' })
    expect(shortcut).toHaveBeenLastCalledWith('g')
  }

  test.each(['', 'Meine Frage'])('a read-only chat gives the keys back and keeps the text in view: "%s"', async (text) => {
    const view = await typeFor('Second chat', text)
    go('/app/projects/p1/chat', 'session=c2')
    view.rerender(page(<Composer conversationId="c2" readOnly />))
    expect(useWaitingText.getState().onItsWay).toBeNull()
    expect(kept()).toEqual(text ? [text] : [])
    if (text) expect(screen.getByTestId('kept-text')).toHaveTextContent(text)
    keysAreShortcutsAgain()
  })

  test('leaving a read-only chat for a new one still brings the text along', async () => {
    const user = userEvent.setup()
    go('/app/projects/p1/chat', 'session=c1')
    const view = render(page(<Composer conversationId="c1" readOnly />))
    await user.click(screen.getByRole('link', { name: 'New chat' }))
    await user.keyboard('Neu')
    expect(kept()).toEqual([])
    act(() => useChatStore.setState({ draftsStarted: 1 }))
    view.rerender(page(<Composer />))
    expect(screen.getByTestId('composer')).toHaveValue('Neu')
  })

  test('a chat that does not exist keeps the text, and no other chat gets it', async () => {
    const view = await typeFor('Second chat', 'Für c2')
    go('/app/projects/p1/chat', 'session=c2')
    view.rerender(page(<Composer />))
    expect(kept()).toEqual([])
    act(() => useChatStore.setState({ linkAsks: { c2: { at: 1, unanswered: true } } }))
    expect(kept()).toEqual(['Für c2'])
    keysAreShortcutsAgain()

    view.rerender(page(<Composer conversationId="c1" />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    view.rerender(page(<Composer conversationId="c2" />))
    expect(screen.getByTestId('composer')).toHaveValue('Für c2')
    expect(kept()).toEqual([])
  })

  test.each(['', 'Meine Frage'])('a jump that is held gives the keys back: "%s"', async (text) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await typeFor('New chat', text)
      act(() => vi.advanceTimersByTime(GIVES_UP_AFTER_MS + 1))
      expect(useWaitingText.getState().onItsWay).toBeNull()
      expect(kept()).toEqual(text ? [text] : [])
      keysAreShortcutsAgain()
    } finally {
      vi.useRealTimers()
    }
  })

  test('a click that leads elsewhere keeps the typed text, which can be discarded', async () => {
    await typeFor('New chat', 'Meine Frage')
    fireEvent.click(screen.getByRole('link', { name: 'Files' }))
    expect(kept()).toEqual(['Meine Frage'])
    keysAreShortcutsAgain()
    fireEvent.click(screen.getByTestId('kept-text').querySelector('[data-attr="kept-text-discard"]')!)
    expect(screen.queryByTestId('kept-text')).not.toBeInTheDocument()
  })

  test('text written for one chat does not move to the next one clicked', async () => {
    const view = await typeFor('Second chat', 'Für c2')
    fireEvent.click(screen.getByRole('link', { name: 'New chat' }))
    go('/app/projects/p1/chat', 'new=1')
    act(() => useChatStore.setState({ draftsStarted: 1 }))
    view.rerender(page(<Composer />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    expect(kept()).toEqual(['Für c2'])
  })

  test.each(['{Escape}', '{Tab}'])('%s leaves the field and keeps the text', async (key) => {
    await typeFor('New chat', 'Meine Frage')
    await userEvent.setup().keyboard(key)
    expect(document.querySelector('[data-waiting-text]')).not.toHaveFocus()
    expect(kept()).toEqual(['Meine Frage'])
    keysAreShortcutsAgain()
  })

  test('a reload brings the text back to the person who wrote it, and to nobody else', async () => {
    await typeFor('New chat', 'Meine Frage')
    act(() => storeKeptText('u1'))
    act(() => useWaitingText.setState({ kept: [] }))
    act(() => restoreKeptText('u2'))
    expect(kept()).toEqual([])

    act(() => useWaitingText.setState({ onItsWay: null, kept: [] }))
    await userEvent.setup().click(screen.getByRole('link', { name: 'New chat' }))
    await userEvent.setup().keyboard('Zweite')
    act(() => storeKeptText('u1'))
    act(() => useWaitingText.setState({ kept: [] }))
    act(() => restoreKeptText('u1'))
    expect(kept()).toEqual(['Zweite'])
  })
})
