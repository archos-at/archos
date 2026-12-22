import { useCallback, useRef, useState, type JSX } from 'react'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useArrivingText, useHeldText, useNewChatPending } from '@/features/layout/hooks/use-arriving-text'
import { useChatStore } from '../store'
import { useChatOnItsWay } from '../waiting-text'
import { WaitingTextField } from './WaitingTextField'

let pathname = '/app/projects/p1/files'
let search = new URLSearchParams()
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => pathname,
  useSearchParams: () => search,
}))

function Composer({ conversationId }: { conversationId?: string }): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const pending = useNewChatPending()
  const { held, hold } = useHeldText()
  const write = useCallback(
    (text: string) => {
      setMessage(text)
      hold(pending ? text : '')
      if (!pending && conversationId) useChatStore.getState().setComposerDraft(conversationId, text)
    },
    [pending, hold, conversationId]
  )
  useArrivingText({ textareaRef: ref, canWrite: true, conversationId, message, write }, held, pending)
  return <textarea data-testid="composer" ref={ref} value={message} onChange={(event) => write(event.target.value)} />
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
  useChatStore.setState({ draftsStarted: 0, composerDrafts: {} })
  useChatOnItsWay.setState({ onItsWay: null })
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
