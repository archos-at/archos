import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { parseWireEvent, type WireEvent } from '@/adapters/api/wire-v2'
import { taskThreadConversationId } from '@/lib/tasks/task-thread'
import { useSessionRows } from './use-session-rows'

const conversation = (id: string, updatedAt: Date, content = ''): Conversation => ({
  id,
  userId: 'u1',
  projectId: null,
  title: `Titel ${id}`,
  messages: [
    { id: `${id}-a`, role: 'assistant', content, timestamp: updatedAt, messageType: 'assistant' },
  ],
  createdAt: updatedAt,
  updatedAt,
})

const asksBack = (conversationId: string, turnId: string): WireEvent => {
  const question = { interaction_id: 'i1', input: 'text' as const, text: 'Welches Bundesland?', options: [], placeholder: null, expires_at: 0 }
  return parseWireEvent({
    v: 2, conversation_id: conversationId, turn_id: turnId, seq: 1, ts: 1,
    type: 'RUN_FINISHED', outcome: 'awaiting_input',
    result: { message_id: 'answer-1', text: question.text, pending_interaction: question },
  })!
}

describe('useSessionRows', () => {
  beforeEach(() => {
    const older = conversation('older', new Date(2026, 8, 24))
    const open = conversation('open', new Date(2026, 8, 25))
    useChatStore.setState({
      currentUserId: 'u1',
      projectId: null,
      currentConversation: open,
      conversations: [older, open],
    })
  })

  test('a job’s per-fire conversation is not listed; a standing task’s one thread is', () => {
    const { conversations } = useChatStore.getState()
    const perFire = { ...conversation('fire-1', new Date(2026, 8, 26)), jobId: 'job-1' }
    const standing = { ...conversation(taskThreadConversationId('job-2'), new Date(2026, 8, 27)), jobId: 'job-2' }
    useChatStore.setState({ conversations: [...conversations, perFire, standing] })
    const { result } = renderHook(() => useSessionRows())
    expect(result.current.map((row) => row.id)).toEqual([standing.id, 'open', 'older'])
  })

  test('a chat that waits for this person’s yes says so, until they decided', () => {
    const waiting = (patch: Partial<Conversation['messages'][number]> = {}): Conversation => ({
      ...conversation('waiting', new Date(2026, 8, 26)),
      messages: [
        { id: 'w-1', role: 'assistant', content: 'Files: Share file', timestamp: new Date(), messageType: 'prompt', promptId: 'p1', promptProposalId: 'prop-1', ...patch },
      ],
    })
    const activityWith = (chat: Conversation) => {
      useChatStore.setState({ conversations: [chat], unseenAnswers: { waiting: 'answered' } })
      return renderHook(() => useSessionRows()).result.current[0]?.activity
    }
    expect(activityWith(waiting())).toBe('waiting')
    expect(activityWith(waiting({ promptFor: 'u2' }))).toBe('answered')
    expect(activityWith(waiting({ isPromptResponded: true }))).toBe('answered')
  })

  test('the caller may name the project, over the store’s', () => {
    const { conversations } = useChatStore.getState()
    useChatStore.setState({
      conversations: [
        ...conversations,
        { ...conversation('here', new Date(2026, 8, 27)), projectId: 'p1' },
        { ...conversation('elsewhere', new Date(2026, 8, 28)), projectId: 'p2' },
      ],
    })
    const { result } = renderHook(() => useSessionRows('p1'))
    expect(result.current.map((row) => row.id)).toEqual(['here'])
  })

  test('a delta that changes only the messages keeps the same list', () => {
    const { result } = renderHook(() => useSessionRows())
    const before = result.current

    act(() => {
      const { conversations } = useChatStore.getState()
      const streamed = { ...conversations[1]!, messages: [...conversations[1]!.messages] }
      streamed.messages[0] = { ...streamed.messages[0]!, content: 'mehr Text', isStreaming: true }
      useChatStore.setState({
        currentConversation: streamed,
        conversations: [conversations[0]!, streamed],
      })
    })

    expect(result.current).toBe(before)
  })

  test('a changed title yields a new row for that session only', () => {
    const { result } = renderHook(() => useSessionRows())
    const [openBefore, olderBefore] = result.current

    act(() => {
      const { conversations } = useChatStore.getState()
      useChatStore.setState({
        conversations: [conversations[0]!, { ...conversations[1]!, title: 'Umbenannt' }],
      })
    })

    expect(result.current[0]).not.toBe(openBefore)
    expect(result.current[0]!.title).toBe('Umbenannt')
    expect(result.current[1]).toBe(olderBefore)
  })

  test('a chat switched to temporary yields a new row that says so (ADR-0180)', () => {
    const { result } = renderHook(() => useSessionRows())
    const [openBefore, olderBefore] = result.current
    expect(openBefore!.temporary).toBe(false)

    act(() => {
      const { conversations } = useChatStore.getState()
      useChatStore.setState({ conversations: [conversations[0]!, { ...conversations[1]!, temporary: true }] })
    })

    expect(result.current[0]).not.toBe(openBefore)
    expect(result.current[0]!.temporary).toBe(true)
    expect(result.current[1]).toBe(olderBefore)
  })

  test('a row says what its chat is doing: working, answer failed or ready, then nothing once opened', () => {
    useChatStore.setState({ turns: {}, unseenAnswers: {} })
    const { result } = renderHook(() => useSessionRows())
    const activityOf = (id: string) => result.current.find((row) => row.id === id)!.activity
    expect(activityOf('older')).toBeNull()
    const openBefore = result.current[0]

    act(() => useChatStore.getState().beginTurn('older', 'turn-1'))
    expect(activityOf('older')).toBe('working')
    expect(result.current[0]).toBe(openBefore)

    act(() => useChatStore.getState().failTurn('turn-1'))
    expect(activityOf('older')).toBe('failed')

    act(() => useChatStore.setState({ unseenAnswers: { older: 'answered' } }))
    expect(activityOf('older')).toBe('answered')

    act(() => useChatStore.getState().selectConversation('older'))
    expect(activityOf('older')).toBeNull()
  })

  test('a chat whose turn ended on a question waits, also once it was opened', () => {
    useChatStore.setState({ turns: {}, unseenAnswers: {} })
    const { result } = renderHook(() => useSessionRows())
    const activity = () => result.current.find((row) => row.id === 'older')!.activity
    act(() => useChatStore.getState().beginTurn('older', 'turn-1'))
    act(() => useChatStore.getState().applyTurnEvents([asksBack('older', 'turn-1')]))
    expect(activity()).toBe('waiting')
    act(() => useChatStore.getState().selectConversation('older'))
    expect(activity()).toBe('waiting')
  })

  describe('each side lists only its own chats (ADR-0193)', () => {
    beforeEach(() => {
      const { conversations } = useChatStore.getState()
      useChatStore.setState({
        conversations: [
          ...conversations,
          { ...conversation('in-p2', new Date(2026, 8, 28)), projectId: 'p2', shared: true },
          { ...conversation('in-p3', new Date(2026, 8, 29)), projectId: 'p3' },
        ],
      })
    })

    test('Persönlich: only the chats without a project', () => {
      const { result } = renderHook(() => useSessionRows(null))
      expect(result.current.map((row) => row.id)).toEqual(['open', 'older'])
    })

    test('Projekt: only that project’s chats, a shared one marked so', () => {
      const { result } = renderHook(() => useSessionRows('p2'))
      expect(result.current.map((row) => [row.id, row.shared])).toEqual([['in-p2', true]])
    })

    test('the store’s side when the caller names none', () => {
      useChatStore.setState({ projectId: 'p3' })
      const { result } = renderHook(() => useSessionRows())
      expect(result.current.map((row) => row.id)).toEqual(['in-p3'])
    })
  })
})
