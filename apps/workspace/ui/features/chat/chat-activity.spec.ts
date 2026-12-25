import { describe, expect, test } from 'vitest'
import type { ChatAttention } from '@/lib/conversations/chat-attention'
import type { TurnView } from '@/lib/turns/turn-fold'
import type { ChatMessage } from './types'
import { chatActivityOf } from './chat-activity'

const at = (minutesAgo: number): Date => new Date(Date.now() - minutesAgo * 60_000)
const said = (id: string, messageType: ChatMessage['messageType'], minutesAgo: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role: messageType === 'user' ? 'user' : 'assistant',
  content: id,
  timestamp: at(minutesAgo),
  messageType,
  ...over,
})
const question = said('q', 'user', 10)
const answer = said('a', 'agent_response', 9)
const prompt = said('p', 'prompt', 9, { promptId: 'p1' })
const listedAs = (messageId: string, minutesAgo: number, over: Partial<ChatAttention> = {}): ChatAttention => ({ messageId, saidAt: at(minutesAgo).toISOString(), waits: false, unread: null, ...over })
const turn = (over: Partial<TurnView> = {}): Record<string, TurnView> => ({ q: { turnId: 'q', conversationId: 'c', phase: 'running', lastSeq: 1, ...over } as TurnView })

const activity = (
  messages: ChatMessage[],
  attention: ChatAttention | null = null,
  known: Partial<Parameters<typeof chatActivityOf>[1]> = {},
  contentLocked = false
) => chatActivityOf({ id: 'c', messages, attention, contentLocked }, { turns: {}, unseenAnswers: {}, currentUserId: 'me', chatOnScreen: null, ...known })

describe('what a chat is doing, from what this browser saw and what the server lists', () => {
  test('a turn running here works, and waits while it asks', () => {
    expect(activity([question], null, { turns: turn() })).toBe('working')
    expect(activity([question], null, { turns: turn({ interaction: { interaction_id: 'p1' } as TurnView['interaction'] }) })).toBe('waiting')
  })

  test('a turn this browser lost sight of has ended once the server lists what came after its question', () => {
    expect(activity([question], listedAs('a', 9, { unread: 'answered' }), { turns: turn() })).toBe('answered')
    expect(activity([question], listedAs('q', 10), { turns: turn() })).toBe('working')
    expect(activity([question], listedAs('older', 60, { unread: 'answered' }), { turns: turn() })).toBe('working')
  })

  test('a chat never opened here says what the server lists', () => {
    expect(activity([], listedAs('p', 9, { waits: true }))).toBe('waiting')
    expect(activity([], listedAs('a', 9, { unread: 'failed' }))).toBe('failed')
    expect(activity([], listedAs('a', 9))).toBeNull()
  })

  test('an answer given here counts before the list is read again, in either order', () => {
    const stale = listedAs('p', 9, { waits: true })
    expect(activity([question, { ...prompt, isPromptResponded: true }], stale)).toBeNull()
    expect(activity([question, prompt, said('q2', 'user', 1)], stale)).toBeNull()
  })

  test('a question answered on another device waits no more', () => {
    expect(activity([question, prompt], listedAs('later', 1, { unread: 'answered' }))).toBe('answered')
  })

  test('the chat on the screen has nothing unread, and still waits while its question is open', () => {
    expect(activity([question, answer], listedAs('a', 9, { unread: 'answered' }), { chatOnScreen: 'c' })).toBeNull()
    expect(activity([question, prompt], null, { chatOnScreen: 'c' })).toBe('waiting')
  })

  test('what the server knows of reading wins over what this browser remembers', () => {
    const unseenAnswers = { c: 'answered' } as const
    expect(activity([question, answer], listedAs('a', 9), { unseenAnswers })).toBeNull()
    expect(activity([question, answer], null, { unseenAnswers })).toBe('answered')
  })

  test('a question for a colleague waits for them, and a chat the person may no longer read says nothing', () => {
    expect(activity([question, { ...prompt, promptFor: 'colleague' }])).toBeNull()
    expect(activity([question, prompt], null, {}, true)).toBeNull()
  })

  test('a note after the question does not answer it', () => {
    expect(activity([question, prompt, said('s', 'status', 1)])).toBe('waiting')
  })
})
