import { useCallback, useRef, useState, type JSX } from 'react'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useArrivingText } from '@/features/layout/hooks/use-arriving-text'
import { useComposerText } from '@/features/layout/hooks/use-composer-text'
import { announceSignOut } from '@/shared/session/sign-out'
import { useChatStore } from '../store'
import { restoreKeptText, storeKeptText, useWaitingText } from '../waiting-text'
import { GIVES_UP_AFTER_MS, WaitingTextField } from './WaitingTextField'

let signedIn: { user: { id: string } | null; organizationId?: string }
vi.mock('@/adapters/auth', () => ({ useAuth: () => signedIn }))

let pathname = '/app/projects/p1/files'
let search = new URLSearchParams()
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => pathname,
  useSearchParams: () => search,
}))

interface ComposerProps {
  conversationId?: string
  readOnly?: boolean
  addressSettled?: boolean
  signingIn?: boolean
}

function Composer({ conversationId, readOnly = false, addressSettled = true, signingIn = false }: ComposerProps): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const composerText = useComposerText({ conversationId, addressSettled, heldText: undefined, setMessage })
  const { arriving, early, keepEarly } = composerText
  const write = useCallback(
    (text: string) => {
      setMessage(text)
      if (arriving || signingIn) return keepEarly(text)
      early.current = null
      if (conversationId) useChatStore.getState().setComposerDraft(conversationId, text)
    },
    [arriving, signingIn, early, keepEarly, conversationId]
  )
  useArrivingText(
    { textareaRef: ref, canWrite: !readOnly && !signingIn, refusesText: readOnly, conversationId, message, write },
    composerText
  )
  return (
    <textarea data-testid="composer" ref={ref} value={message} disabled={readOnly} onChange={(event) => write(event.target.value)} />
  )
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
  signedIn = { user: { id: 'u1' }, organizationId: 'o1' }
  window.sessionStorage.clear()
  go('/app/projects/p1/files')
  shortcut.mockReset()
  window.removeEventListener('keydown', onShortcut)
  window.addEventListener('keydown', onShortcut)
  useChatStore.setState({ draftsStarted: 0, composerDrafts: {}, serverSides: {}, linkAsks: {}, conversations: [] })
  useWaitingText.setState({ owner: null, onItsWay: null, kept: [] })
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

  test.each(['comes after all', 'is asked for again'])('a new chat that took too long gets the text when it %s', async (how) => {
    go('/app/projects/p1/chat', 'session=c1')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      const view = render(page(<Composer conversationId="c1" />))
      await user.click(screen.getByRole('link', { name: 'New chat' }))
      await user.keyboard('Meine Frage')
      act(() => void vi.advanceTimersByTime(GIVES_UP_AFTER_MS))
      expect(screen.getByTestId('kept-text')).toHaveTextContent('Meine Frage')
      expect(screen.getByTestId('composer')).toHaveValue('')

      if (how === 'is asked for again') await user.click(screen.getByRole('link', { name: 'New chat' }))
      go('/app/projects/p1/chat')
      act(() => useChatStore.setState({ draftsStarted: 1 }))
      view.rerender(page(<Composer />))
      expect(screen.getByTestId('composer')).toHaveValue('Meine Frage')
      expect(screen.queryByTestId('kept-text')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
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

describe('text typed into the field before the page knows its chat', () => {
  const kept = (): string[] => useWaitingText.getState().kept.map((entry) => entry.text)
  const composer = (): HTMLElement => screen.getByTestId('composer')
  const type = (value: string): void => void fireEvent.change(composer(), { target: { value } })
  const drafts = (): Record<string, string> => useChatStore.getState().composerDrafts

  test('goes to the chat the address names, not to the one that was open last', () => {
    go('/app/projects/p1/chat', 'session=c2')
    useChatStore.setState({ composerDrafts: { c1: 'Alt', c2: 'Entwurf' } })
    const view = render(page(<Composer conversationId="c1" addressSettled={false} signingIn />))
    expect(composer()).toHaveValue('')
    type('Für c2')
    view.rerender(page(<Composer conversationId="c1" addressSettled={false} />))
    view.rerender(page(<Composer conversationId="c1" />))
    expect(drafts()).toEqual({ c1: 'Alt', c2: 'Entwurf' })
    view.rerender(page(<Composer conversationId="c2" />))
    expect(composer()).toHaveValue('Entwurf\n\nFür c2')
    expect(drafts()).toEqual({ c1: 'Alt', c2: 'Entwurf\n\nFür c2' })
  })

  test('is offered to copy when that chat cannot be opened', () => {
    go('/app/projects/p1/chat', 'session=c2')
    useChatStore.setState({ composerDrafts: { c1: 'Alt' } })
    const view = render(page(<Composer conversationId="c1" addressSettled={false} />))
    type('Für c2')
    go('/app/projects/p1/chat')
    view.rerender(page(<Composer conversationId="c1" />))
    expect(composer()).toHaveValue('Alt')
    expect(drafts()).toEqual({ c1: 'Alt' })
    expect(kept()).toEqual(['Für c2'])
    expect(screen.getByTestId('kept-text')).toHaveTextContent('Für c2')
  })

  test('waits for the chat a plain address resumes', () => {
    go('/app/projects/p1/chat')
    const view = render(page(<Composer addressSettled={false} />))
    type('Weiter')
    view.rerender(page(<Composer conversationId="c3" />))
    expect(composer()).toHaveValue('Weiter')
    expect(drafts()).toEqual({ c3: 'Weiter' })
  })

  test('a draft deleted while the sign-in is checked again stays deleted', () => {
    go('/app/projects/p1/chat', 'session=c1')
    useChatStore.setState({ composerDrafts: { c1: 'Alt' } })
    const view = render(page(<Composer conversationId="c1" />))
    expect(composer()).toHaveValue('Alt')
    view.rerender(page(<Composer conversationId="c1" signingIn />))
    type('')
    view.rerender(page(<Composer conversationId="c1" />))
    expect(composer()).toHaveValue('')
    expect(drafts().c1 ?? '').toBe('')
  })
})

describe('kept text and whose it is', () => {
  const kept = (): string[] => useWaitingText.getState().kept.map((entry) => entry.text)
  const setAside = async (): Promise<ReturnType<typeof render>> => {
    const view = render(page(null))
    await userEvent.setup().click(screen.getByRole('link', { name: 'New chat' }))
    await userEvent.setup().keyboard('Meine Frage{Escape}')
    expect(kept()).toEqual(['Meine Frage'])
    return view
  }

  test.each([
    ['another office', { user: { id: 'u1' }, organizationId: 'o2' }],
    ['another person', { user: { id: 'u2' }, organizationId: 'o1' }],
  ])('does not reach %s on the same tab', async (_who, next) => {
    const view = await setAside()
    signedIn = next
    go('/app/projects/p1/chat')
    act(() => useChatStore.setState({ draftsStarted: 1 }))
    view.rerender(page(<Composer />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    expect(kept()).toEqual([])
  })

  test('does not reach another office over a full page load', async () => {
    const view = await setAside()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    view.unmount()
    useWaitingText.setState({ owner: null, onItsWay: null, kept: [] })
    signedIn = { user: { id: 'u1' }, organizationId: 'o2' }
    render(page(null))
    expect(kept()).toEqual([])
  })

  test('comes back to the same person in the same office over a full page load', async () => {
    const view = await setAside()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    view.unmount()
    useWaitingText.setState({ owner: null, onItsWay: null, kept: [] })
    render(page(null))
    expect(kept()).toEqual(['Meine Frage'])
  })

  test('is dropped when the person signs out', async () => {
    await setAside()
    act(() => announceSignOut())
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(kept()).toEqual([])
    expect(window.sessionStorage).toHaveLength(0)
  })

  test('typed into the composer, does not reach the next person', () => {
    go('/app/projects/p1/chat', 'session=c1')
    const view = render(page(<Composer conversationId="c1" />))
    view.rerender(page(<Composer conversationId="c1" signingIn />))
    fireEvent.change(screen.getByTestId('composer'), { target: { value: 'Geheim' } })
    signedIn = { user: { id: 'u2' }, organizationId: 'o1' }
    view.rerender(page(<Composer conversationId="c1" />))
    expect(screen.getByTestId('composer')).toHaveValue('')
    expect(useChatStore.getState().composerDrafts.c1 ?? '').toBe('')
  })
})
