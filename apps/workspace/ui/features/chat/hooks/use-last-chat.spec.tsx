import { beforeEach, describe, expect, test } from 'vitest'
import { act, renderHook } from '@/test-utils'
import { serverSideKey, useChatStore } from '../store'
import type { Conversation } from '../types'
import { useLastChat } from './use-last-chat'

const HOUR = 3_600_000
const LONG_AGO = Date.parse('2026-12-01T09:00:00Z')
const PROJECT = 'p1'

const chat = (id: string, hour: number, over: Partial<Conversation> = {}): Conversation => ({
  id,
  userId: 'u1',
  projectId: PROJECT,
  title: `Gespräch ${id}`,
  messages: [],
  createdAt: new Date(LONG_AGO),
  updatedAt: new Date(LONG_AGO + hour * HOUR),
  ...over,
})

const listed = (...ids: string[]) => ({ serverSides: { [serverSideKey('project', PROJECT)]: { ids, since: LONG_AGO + 48 * HOUR } } })

beforeEach(() => {
  useChatStore.setState({ currentUserId: 'u1', currentConversation: null, serverSides: {}, conversations: [chat('older', 1), chat('newest', 2)] })
})

describe('the last chat of a project', () => {
  test('is only a candidate until the server has said which chats still exist', () => {
    const { result } = renderHook(() => useLastChat(PROJECT))
    expect(result.current).toMatchObject({ chat: { id: 'newest' }, isConfirmed: false })
    act(() => useChatStore.setState(listed('older', 'newest')))
    expect(result.current).toMatchObject({ chat: { id: 'newest' }, isConfirmed: true })
  })

  test('is never one that was deleted elsewhere', () => {
    useChatStore.setState(listed('older'))
    const { result } = renderHook(() => useLastChat(PROJECT))
    expect(result.current).toMatchObject({ chat: { id: 'older' }, isConfirmed: true })
    act(() => useChatStore.setState(listed()))
    expect(result.current).toBeNull()
  })

  test('is one the person can go on with: not the open one, an untitled one, a closed one or one the agent began', () => {
    const conversations = [
      chat('mine', 1),
      chat('open', 9),
      chat('untitled', 8, { title: '' }),
      chat('closed', 7, { contentLocked: true }),
      chat('agent', 6, { startedByAgent: true }),
      chat('elsewhere', 5, { projectId: 'p2' }),
    ]
    useChatStore.setState({ conversations, currentConversation: conversations[1], ...listed(...conversations.map(({ id }) => id)) })
    expect(renderHook(() => useLastChat(PROJECT)).result.current?.chat.id).toBe('mine')
  })
})
