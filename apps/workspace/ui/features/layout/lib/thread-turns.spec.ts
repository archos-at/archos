import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/features/chat/types'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { replyTurnId } from '@/lib/turns/reply-turn'
import { goesOnUnder, stepsAfterDecision, threadTurns } from './thread-turns'

const CHAT = 'conv-1'
const said = (id: string, fields: Partial<ChatMessage>): ChatMessage => ({ id, role: 'assistant', content: id, timestamp: new Date(0), ...fields })
const question = (id: string) => said(id, { role: 'user', messageType: 'user' })
const approval = (id: string) => said(id, { messageType: 'prompt', promptId: `int-${id}`, promptProposalId: `prop-${id}` })
const asked = (id: string) => said(id, { messageType: 'prompt', promptId: `int-${id}` })
const answer = (id: string) => said(id, { messageType: 'agent_response' })
const afterYes = (id: string) => replyTurnId(CHAT, { turnId: id, interactionId: `int-${id}` })

const PAUSED = [question('q1'), approval('a1'), approval('a2'), answer('r1'), question('q2'), answer('r2')]

describe('a thread cut into its turns', () => {
  const turns = threadTurns(PAUSED, CHAT)

  it('gives every decision its own turn, all working on the one question', () => {
    expect([...turns.byRow].map(([row, turn]) => [row, turn.turnId, turn.question.id, turn.messages.map(({ id }) => id)])).toEqual([
      ['q1', 'q1', 'q1', ['a1']],
      ['a1', afterYes('a1'), 'q1', ['a2']],
      ['a2', afterYes('a2'), 'q1', ['r1']],
      ['q2', 'q2', 'q2', ['r2']],
    ])
    expect(turns.rowKeyOf.get('r1')).toBe('answer:a2')
    expect(turns).toMatchObject({ lastRowId: 'q2', lastMessageId: 'r2', lastQuestionId: 'q2' })
  })

  it('gives the answer to a question its own turn too, unless it was asked while the turn went on', () => {
    const rows = (messages: ChatMessage[]) =>
      [...threadTurns(messages, CHAT).byRow].map(([row, turn]) => [row, turn.turnId, turn.question.id, turn.messages.map(({ id }) => id)])
    expect(rows([question('q1'), asked('a1'), answer('r1')])).toEqual([
      ['q1', 'q1', 'q1', ['a1']],
      ['a1', afterYes('a1'), 'q1', ['r1']],
    ])
    expect(rows([question('q1'), { ...asked('a1'), promptParentId: 'q1' }, answer('r1')])).toEqual([['q1', 'q1', 'q1', ['a1', 'r1']]])
  })

  it('leaves the page where it stands when a decision sets the work going', () => {
    expect(goesOnUnder(turns, afterYes('a1'), 'q1')).toBe('q1')
    expect(goesOnUnder(turns, afterYes('a1'), null)).toBe(afterYes('a1'))
    expect(goesOnUnder(turns, 'q2', 'q1')).toBe('q2')
    expect(goesOnUnder(turns, null, 'q1')).toBeNull()
  })
})

describe('the steps after a decision', () => {
  const step = (id: string, action: Partial<StoredAction>): StoredThinkingStep => ({
    id,
    userMessageId: 'a1',
    timestamp: '2026-10-13T08:00:00.000Z',
    isComplete: true,
    kind: 'action',
    action: { verb: 'workspace', status: 'ok', ...action },
  })
  const steps = [step('decided', { target: 'connector-call' }), step('files', { target: 'document-list' }), step('next', { target: 'connector-call' })]
  const shown = (status: Parameters<typeof stepsAfterDecision>[1]) => stepsAfterDecision(steps, status).map(({ id }) => id)

  it('leave out the decided call, which its own line tells', () => {
    expect(shown('applied')).toEqual(['files', 'next'])
    expect(shown('failed')).toEqual(['files', 'next'])
  })

  it('stay whole where the call never ran', () => {
    expect(shown('dismissed')).toEqual(['decided', 'files', 'next'])
    expect(shown(undefined)).toEqual(['decided', 'files', 'next'])
  })
})
