import { act, render, screen } from '@/test-utils'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { OpenSetupsProvider } from '@/components/shell/setup-progress'
import { useChatStore } from '@/features/chat/store'
import { markConversationMinted, resetConversationsOnServer } from '@/features/chat/conversation-on-server'
import { resetTemporarySettling, setConversationTemporary } from '@/features/chat/lib/temporary-conversation'
import { WelcomeState } from './chat-area-states'

const auth = {
  user: { name: 'Anna Berger' } as { name: string } | null,
  isLoading: false,
  absence: null as null | 'signed-out' | 'without-organization',
}
vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/p-1/chat', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => auth }))

describe('WelcomeState', () => {
  test('seven minutes past midnight on a computer in Vienna it says hello, by that computer’s clock', () => {
    vi.stubEnv('TZ', 'Europe/Vienna')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T23:07:00Z'))

    render(<WelcomeState isAuthenticated />)

    expect(screen.getByRole('heading')).toHaveTextContent('Hello, Anna.')
  })

  test('says under the greeting who sees the chat, and nothing about what the agent writes', () => {
    render(<WelcomeState isAuthenticated />)

    expect(screen.getByRole('heading')).toHaveTextContent('Anna')
    expect(screen.getByTestId('new-chat-only-you')).toHaveTextContent('Only you see this chat.')
    expect(screen.queryByText(/drafts/i)).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbound-mail-waiting-line')).not.toBeInTheDocument()
  })

  test('an open setup is offered in the browser and stays out of the way beside a drawing', () => {
    act(() => useChatStore.setState({ projectId: 'p-1' }))
    const start = <OpenSetupsProvider value={{ 'p-1': 'questions' }}><WelcomeState isAuthenticated /></OpenSetupsProvider>
    const { unmount } = render(start)
    expect(screen.getByTestId('setup-resume-card')).toBeInTheDocument()
    unmount()

    vi.stubGlobal('CadHost', {})
    render(start)
    expect(screen.queryByTestId('setup-resume-card')).not.toBeInTheDocument()
  })

  test('while the sign-in is still loading it greets, and never shows a signed-in person the sign-in prompt', () => {
    auth.user = null
    auth.isLoading = true
    render(<WelcomeState isAuthenticated={false} />)
    expect(screen.getByTestId('new-chat-greeting')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument()
  })

  test('somebody signed out reads that, with the way back in, and nothing about their organization', () => {
    Object.assign(auth, { user: null, absence: 'signed-out' })
    render(<WelcomeState isAuthenticated={false} />)
    expect(screen.getByRole('heading')).toHaveTextContent('You are signed out')
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('target', '_blank')
    expect(screen.queryByText(/organization/i)).not.toBeInTheDocument()
  })

  test('only somebody without a verified organization reads about it', () => {
    Object.assign(auth, { user: null, absence: 'without-organization' })
    render(<WelcomeState isAuthenticated={false} />)
    expect(screen.getByRole('heading')).toHaveTextContent(/organization/i)
  })

  test('a temporary chat swaps the greeting for its title and what it means, in the same place', () => {
    markConversationMinted('c-1')
    const draft = { id: 'c-1', userId: 'u-1', title: '', messages: [], createdAt: new Date(), updatedAt: new Date() }
    act(() => useChatStore.setState({ currentConversation: draft, conversations: [draft] }))
    const { rerender } = render(<WelcomeState isAuthenticated />)
    expect(screen.getByTestId('new-chat-greeting')).not.toHaveAttribute('aria-hidden')
    expect(screen.getByTestId('new-chat-temporary')).toHaveAttribute('aria-hidden', 'true')

    act(() => setConversationTemporary('c-1', true))
    rerender(<WelcomeState isAuthenticated />)

    expect(screen.getByRole('heading')).toHaveTextContent('Temporary chat')
    expect(screen.getByTestId('new-chat-temporary')).toHaveTextContent('keeps nothing from it')
    expect(screen.getByTestId('new-chat-greeting')).toHaveAttribute('aria-hidden', 'true')
    for (const face of ['new-chat-greeting', 'new-chat-temporary']) {
      expect(screen.getByTestId(face)).toHaveClass('col-start-1', 'row-start-1')
    }
    expect(screen.getByTestId('new-chat-temporary')).toHaveClass('transition-opacity', 'motion-reduce:transition-none')
    expect(screen.getByTestId('new-chat-greeting')).not.toHaveClass('transition-opacity')
  })
})

afterEach(() => {
  auth.user = { name: 'Anna Berger' }
  auth.isLoading = false
  auth.absence = null
  act(() => {
    resetConversationsOnServer()
    resetTemporarySettling()
    useChatStore.setState({ currentConversation: null, conversations: [], projectId: null })
  })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})
