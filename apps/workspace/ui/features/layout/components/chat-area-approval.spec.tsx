import { act, render, screen, waitFor, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { shareCall, SUMMARY } from '@/features/cards/components/connector-call-test-kit'
import { decidedByAnna, PROPOSAL_ID, resetKit, serve } from '@/features/cards/components/proposal-test-kit'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { replyTurnId } from '@/lib/turns/reply-turn'
import { ChatArea } from './ChatArea'

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'u1', name: 'Max Mustermann' } }),
}))

const at = (minute: number): Date => new Date(2026, 9, 13, 8, minute)
const steps = (userMessageId: string, target: string): StoredThinkingStep[] => [
  { id: `${userMessageId}-${target}`, userMessageId, timestamp: at(0).toISOString(), isComplete: true, kind: 'action', action: { verb: 'workspace', target, status: 'ok' } },
]
const QUESTION: ChatMessage = {
  id: 'q1',
  role: 'user',
  messageType: 'user',
  content: 'Share the plan with Anna',
  timestamp: at(0),
  authorUserId: 'u1',
  thinkingSteps: steps('q1', 'document-list'),
}
const APPROVAL: ChatMessage = {
  id: 'm1',
  role: 'assistant',
  messageType: 'prompt',
  content: SUMMARY,
  promptId: 'p1',
  promptInputType: 'text',
  promptProposalId: PROPOSAL_ID,
  timestamp: at(1),
}
const DECIDED: ChatMessage = { ...APPROVAL, isPromptResponded: true, promptResponse: 'Allowed once', promptRespondedAt: at(2).toISOString() }
const ANSWER: ChatMessage = { id: 'r1', role: 'assistant', messageType: 'agent_response', content: 'Anna can open the plan now.', timestamp: at(3) }

const chatWith = (messages: ChatMessage[]): void => {
  const chat = { id: 's_1', userId: 'u1', projectId: null, title: 'Plan', messages, createdAt: at(0), updatedAt: at(3) }
  useChatStore.setState({ currentUserId: 'u1', conversations: [chat], currentConversation: chat, turns: {}, resumableTurn: null, isRecoveryPending: false, currentUserMessageId: null, hasHydrated: true })
}
const row = (id: string): HTMLElement => {
  const found = document.getElementById(`message-${id}`)
  if (!found) throw new Error(`no row for ${id}`)
  return found
}

beforeEach(() => {
  resetDecidedProposals()
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
})
afterEach(resetKit)

describe('a turn that paused at a connector call', () => {
  test('shows one line that waits, and neither an answer nor a question', async () => {
    serve(shareCall())
    chatWith([QUESTION, APPROVAL])
    render(<ChatArea isAuthenticated />)
    expect(await within(row('m1')).findByTestId('connector-call-line')).toHaveTextContent('waits for your permission')
    expect(within(row('m1')).queryByRole('button')).toBeNull()
    expect(within(row('m1')).queryByRole('textbox')).toBeNull()
  })

  test('reads as one piece of work once it went on, with no bubble for the decision', async () => {
    serve(shareCall(undefined, decidedByAnna('applied', [{ label: SUMMARY, ok: true }])))
    const reply = replyTurnId('s_1', { turnId: 'm1', interactionId: 'p1' })
    chatWith([QUESTION, { ...DECIDED, thinkingSteps: steps(reply, 'document-get') }, ANSWER])
    render(<ChatArea isAuthenticated />)
    await waitFor(() => expect(within(row('m1')).getByTestId('connector-call-line')).toHaveTextContent('done'))
    expect(screen.queryByText('Allowed once')).toBeNull()
    expect(screen.getByText(/Anna can open the plan now/)).toBeInTheDocument()
    expect(document.querySelectorAll('[id^="message-"]')).toHaveLength(3)
  })

  test('does not call the answer general knowledge when the call was all it did', async () => {
    serve(shareCall(undefined, decidedByAnna('applied', [{ label: SUMMARY, ok: true }])))
    const reply = replyTurnId('s_1', { turnId: 'm1', interactionId: 'p1' })
    const looked: StoredThinkingStep = { id: 'status:documents', userMessageId: reply, timestamp: at(2).toISOString(), isComplete: true, kind: 'status', slot: 'documents' }
    chatWith([QUESTION, { ...DECIDED, thinkingSteps: [looked] }, ANSWER])
    render(<ChatArea isAuthenticated />)
    await waitFor(() => expect(within(row('m1')).getByTestId('connector-call-line')).toHaveTextContent('done'))
    expect(screen.queryByTestId('derivation-no-research')).toBeNull()
  })

  test('says that it looks for the answer while the turn after a decision is lost', async () => {
    serve(shareCall(undefined, decidedByAnna('applied', [{ label: SUMMARY, ok: true }])))
    chatWith([QUESTION, DECIDED])
    const { container } = render(<ChatArea isAuthenticated />)
    await within(row('m1')).findByTestId('connector-call-line')
    const before = container.textContent
    act(() => useChatStore.setState({ isRecoveryPending: true }))
    await waitFor(() => expect(container.textContent).not.toBe(before))
  })
})
