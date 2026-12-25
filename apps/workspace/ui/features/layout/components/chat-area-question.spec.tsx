import { act, render, screen, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { replyTurnId } from '@/lib/turns/reply-turn'
import { ChatArea } from './ChatArea'

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'u1', name: 'Max Mustermann' } }),
}))

const CHAT = 's_1'
const REPLY = replyTurnId(CHAT, { turnId: 'm1', interactionId: 'p1' })
const at = (minute: number): Date => new Date(2026, 11, 23, 8, minute)
const step = (userMessageId: string, target: StoredAction['target']): StoredThinkingStep => ({
  id: `${userMessageId}-${target}`,
  userMessageId,
  timestamp: at(0).toISOString(),
  isComplete: true,
  kind: 'action',
  action: { verb: 'workspace', target, status: 'ok' },
})
const QUESTION: ChatMessage = {
  id: 'q1',
  role: 'user',
  messageType: 'user',
  content: 'File everything on OIB 2',
  timestamp: at(0),
  authorUserId: 'u1',
  thinkingSteps: [step('q1', 'document-list'), step('q1', 'project-list')],
}
const ASKED: ChatMessage = {
  id: 'm1',
  role: 'assistant',
  messageType: 'prompt',
  content: 'Which guideline do you mean?',
  promptId: 'p1',
  promptInputType: 'choice',
  promptQuestions: [{ question: 'Which guideline do you mean?', options: [{ label: 'OIB 2' }, { label: 'OIB 2.1' }] }],
  timestamp: at(1),
}
const REPLIED: ChatMessage = { ...ASKED, isPromptResponded: true, promptResponse: 'OIB 2', promptRespondedAt: at(2).toISOString() }
const ANSWER: ChatMessage = { id: 'r1', role: 'assistant', messageType: 'agent_response', content: 'The page is filed.', timestamp: at(3) }

type Chat = Partial<ReturnType<typeof useChatStore.getState>>
const show = (messages: ChatMessage[], state: Chat = {}): void => {
  const chat = { id: CHAT, userId: 'u1', projectId: null, title: 'OIB 2', messages, createdAt: at(0), updatedAt: at(3) }
  useChatStore.setState({
    currentUserId: 'u1',
    conversations: [chat],
    currentConversation: chat,
    turns: {},
    resumableTurn: null,
    isRecoveryPending: false,
    isStreaming: false,
    currentUserMessageId: null,
    hasHydrated: true,
    ...state,
  })
  render(<ChatArea isAuthenticated />)
}
const derivationOf = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`#message-${id} [data-derivation-trigger]`)

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
})

describe('a turn that ended on a question', () => {
  test('waits on the line of the message that led to it while the question is open', () => {
    show([QUESTION, ASKED])
    expect(derivationOf('q1')).toHaveAccessibleName(/^Waiting for response/)
    expect(derivationOf('m1')).toBeNull()
  })

  test('goes on under the question, with the steps of the reply as they come', () => {
    show([QUESTION, { ...REPLIED, thinkingSteps: [step(REPLY, 'document-get')] }])
    act(() => useChatStore.getState().beginTurn(CHAT, REPLY))
    expect(derivationOf('m1')).toHaveAccessibleName(/^Thinking in progress/)
    expect(derivationOf('q1')).not.toHaveAccessibleName(/in progress|Interrupted/)
  })

  test('keeps the steps of both turns once it is answered', () => {
    show([QUESTION, { ...REPLIED, thinkingSteps: [step(REPLY, 'document-get'), step(REPLY, 'document-search')] }, ANSWER])
    for (const id of ['q1', 'm1']) expect(derivationOf(id)).toHaveAccessibleName(/^Done/)
  })

  test('is not called an answer without research for having asked', () => {
    const looked: StoredThinkingStep = { id: 'status:documents', userMessageId: 'q1', timestamp: at(0).toISOString(), isComplete: true, kind: 'status', slot: 'documents' }
    show([{ ...QUESTION, thinkingSteps: [looked] }, REPLIED, ANSWER])
    expect(screen.queryByTestId('derivation-no-research')).toBeNull()
  })

  test('offers to go on under the question once the reply’s turn is lost', () => {
    show([QUESTION, REPLIED])
    expect(derivationOf('m1')).toHaveAccessibleName(/^Interrupted/)
    expect(within(document.getElementById('message-m1')!).getByTestId('thinking-continue')).toBeInTheDocument()
    expect(screen.getAllByTestId('thinking-continue')).toHaveLength(1)
  })
})

describe('a turn this page is about to join again after a reload', () => {
  test.each([
    ['a message', [{ ...QUESTION, thinkingSteps: undefined }], 'q1', 'q1'],
    ['the answer to a question', [QUESTION, REPLIED], 'm1', REPLY],
  ])('is fetched, and not offered to start over, when %s started it', (_what, messages, row, turnId) => {
    show(messages, { resumableTurn: { conversationId: CHAT, turnId } })
    expect(derivationOf(row)).toHaveAccessibleName(/^Fetching the answer/)
    expect(screen.queryByTestId('thinking-continue')).toBeNull()
  })
})
