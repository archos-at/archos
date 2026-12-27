import { StrictMode, type ReactElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { act, render } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { carryToChat, takeCarried } from '@/shared/carried-to-chat'
import { ProjectChatClient } from './project-chat-client'

let address = new URLSearchParams()
const router = { replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => address }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ isAuthenticated: true, signIn: vi.fn() }) }))
vi.mock('@/features/layout', () => ({ MainLayout: () => null }))
vi.mock('@/features/documents/hooks/use-citation-peek', () => ({ useCitationPeek: vi.fn() }))

const LAST: Conversation = {
  id: 'last-chat',
  userId: 'user-1',
  projectId: 'p1',
  title: 'Fluchtwege prüfen',
  messages: [{ id: 'm1', role: 'user', content: 'Passt der Fluchtweg?', timestamp: new Date() }],
  createdAt: new Date(),
  updatedAt: new Date(),
}

const open = (search: string): void => {
  address = new URLSearchParams(search)
  window.history.replaceState(null, '', `/app/projects/p1/chat?${search}`)
}

const page = (): ReactElement => <ProjectChatClient projectId="p1" projectName="Lacknergasse" />

beforeEach(() => {
  takeCarried()
  useChatStore.setState({
    currentUserId: 'user-1',
    projectId: null,
    conversations: [LAST],
    currentConversation: LAST,
    lastChatBySide: { p1: LAST.id },
    composerPrefill: null,
    loadServerConversations: vi.fn(async () => {}),
    hydrateConversationMessages: vi.fn(async () => {}),
  })
})

test.each([
  ['once', page],
  ['again, as when a kept page is shown again', () => <StrictMode>{page()}</StrictMode>],
])('a new chat asked for from another page never reopens the last one, its effects running %s', (_, shown) => {
  carryToChat({ files: [], message: 'Ich möchte eine Automatisierung einrichten.' })
  open('new=1')
  const { rerender } = render(shown())
  expect(useChatStore.getState().currentConversation).toBeNull()

  act(() => open(''))
  rerender(shown())
  expect(useChatStore.getState().composerPrefill).toMatchObject({ text: 'Ich möchte eine Automatisierung einrichten.', send: true })
  expect(useChatStore.getState().currentConversation).toBeNull()
})

test('the chat page opened without asking for a new chat still returns to the last one', () => {
  useChatStore.setState({ currentConversation: null })
  open('')
  render(page())
  expect(useChatStore.getState().currentConversation?.id).toBe(LAST.id)
})
