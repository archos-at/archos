/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { askAnswerMessageId } from './answer-ids'
import { questionOfTurn, replyTurnId, withTurnSteps } from './reply-turn'

const CONVERSATION = 'conv-1'
const user = (id: string) => ({ id, role: 'user', messageType: 'user' })
const promptOf = (turnId: string, promptId: string) => ({
  id: askAnswerMessageId(CONVERSATION, turnId),
  role: 'assistant',
  messageType: 'prompt',
  promptId,
})
const step = (id: string, turnId: string): StoredThinkingStep => ({
  id,
  userMessageId: turnId,
  timestamp: '2026-12-22T13:45:24.000Z',
  isComplete: true,
  kind: 'action',
})
const listed = (steps: StoredThinkingStep[]) => steps.map(({ id, userMessageId }) => [id, userMessageId])

describe('questionOfTurn', () => {
  const first = promptOf('q-1', 'int-1')
  const firstReply = replyTurnId(CONVERSATION, { turnId: first.id, interactionId: 'int-1' })
  const second = promptOf(firstReply, 'int-2')
  const secondReply = replyTurnId(CONVERSATION, { turnId: second.id, interactionId: 'int-2' })

  it('names the same turn as the agent host does', () => {
    expect(replyTurnId('conv_1', { turnId: 'answer-1', interactionId: 'int-1' })).toBe('bf1b3b18-bf98-573b-8e22-6db79bf4f639')
  })

  it('is the message itself for a turn a person asked', () => {
    expect(questionOfTurn([user('q-1')], CONVERSATION, 'q-1')?.id).toBe('q-1')
  })

  it('leads a reply back to the question, past what a colleague wrote in between', () => {
    const thread = [user('q-1'), user('colleague'), first]
    expect(questionOfTurn(thread, CONVERSATION, firstReply)?.id).toBe('q-1')
  })

  it('leads the reply to a second question back to the same first question', () => {
    const thread = [user('q-0'), user('q-1'), first, user('colleague'), second]
    expect(questionOfTurn(thread, CONVERSATION, secondReply)?.id).toBe('q-1')
  })

  it('knows nothing of a turn no prompt here was answered with', () => {
    expect(questionOfTurn([user('q-1'), first], CONVERSATION, secondReply)).toBeUndefined()
  })
})

describe('withTurnSteps', () => {
  it('puts a reply’s steps behind the question’s, each under an id of its own', () => {
    const held = [step('look:1', 'q-1')]
    const both = withTurnSteps(held, [step('look:1', 'reply'), step('tool:2', 'reply')], { turnId: 'reply', questionId: 'q-1' })
    expect(listed(both)).toEqual([['look:1', 'q-1'], ['look:1@reply', 'reply'], ['tool:2', 'reply']])
  })

  it('changes nothing when the same steps are stored again, and keeps untouched steps identical', () => {
    const held = [step('look:1', 'q-1')]
    const own = [step('look:1', 'reply')]
    const turn = { turnId: 'reply', questionId: 'q-1' }
    const once = withTurnSteps(held, own, turn)
    const twice = withTurnSteps(once, own, turn)
    expect(twice).toHaveLength(2)
    expect(twice.every((entry, index) => entry === once[index])).toBe(true)
  })

  it('keeps a reply’s steps when the question’s own are stored late', () => {
    const late = withTurnSteps([step('b', 'reply')], [step('a', 'q-1')], { turnId: 'q-1', questionId: 'q-1' })
    expect(listed(late)).toEqual([['a', 'q-1'], ['b', 'reply']])
  })
})
