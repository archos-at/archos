import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import { PersonalChatClient } from './personal-chat-client'

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/app/personal/chat',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ isAuthenticated: true, signIn: vi.fn() }) }))
vi.mock('@/features/layout', () => ({ MainLayout: () => null }))

afterEach(() => window.history.replaceState(null, '', '/'))

describe('?new=1 on the personal chat', () => {
  it('is gone once the draft has started, so nothing typed into the draft waits on a server navigation', () => {
    window.history.replaceState(null, '', '/app/personal/chat?new=1&session=old#top')
    useChatStore.setState({ currentUserId: 'u1', loadServerConversations: vi.fn(async () => {}) })

    render(<PersonalChatClient canCollaborate={false} />)

    expect(window.location.search + window.location.hash).toBe('#top')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
