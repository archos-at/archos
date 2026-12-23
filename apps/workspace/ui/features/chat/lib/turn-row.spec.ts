import { describe, expect, it } from 'vitest'
import { replyTurnId } from '@/lib/turns/reply-turn'
import type { ChatMessage } from '../types'
import { openApprovalIn } from './turn-selectors'
import { endsOnApproval, startsTurn, turnRowIndex, turnStartedBy } from './turn-row'

const CHAT = 'conv-1'
const at = new Date('2026-10-13T08:00:00.000Z')
const question: ChatMessage = { id: 'q1', role: 'user', messageType: 'user', content: 'Share it', timestamp: at, authorUserId: 'u1' }
const approval: ChatMessage = {
  id: 'a1',
  role: 'assistant',
  messageType: 'prompt',
  content: 'Files: Share file',
  promptId: 'int-1',
  promptProposalId: 'prop-1',
  timestamp: at,
}
const asked: ChatMessage = { ...approval, id: 'a2', promptProposalId: undefined }
const REPLY = replyTurnId(CHAT, { turnId: 'a1', interactionId: 'int-1' })

describe('the row a turn’s steps stand on', () => {
  it('is the question, or the approval whose decision started the turn', () => {
    expect([question, approval, asked].map(startsTurn)).toEqual([true, true, false])
    expect(turnStartedBy(CHAT, question)).toBe('q1')
    expect(turnStartedBy(CHAT, approval)).toBe(REPLY)
    expect(turnRowIndex([question, approval], { conversationId: CHAT, turnId: 'q1' })).toBe(0)
    expect(turnRowIndex([question, approval], { conversationId: CHAT, turnId: REPLY })).toBe(1)
    expect(turnRowIndex([question, approval], { conversationId: CHAT, turnId: 'elsewhere' })).toBe(-1)
  })

  it('is no approval asked in the middle of a running turn', () => {
    expect(endsOnApproval({ ...approval, promptParentId: 'q1' })).toBe(false)
  })
})

describe('the approval a chat ends on', () => {
  const open = (last: Partial<ChatMessage> = {}, state: Partial<Parameters<typeof openApprovalIn>[0]> = {}) =>
    openApprovalIn({
      currentConversation: { id: CHAT, messages: [question, { ...approval, ...last }] },
      turns: {},
      resumableTurn: null,
      isRecoveryPending: false,
      ...state,
    })
  const decided = { isPromptResponded: true, promptResponse: 'Declined' }

  it('waits for the person who asked', () => {
    expect(open()).toMatchObject({ messageId: 'a1', interactionId: 'int-1', proposalId: 'prop-1', askedOf: 'u1', stalledOn: null })
    expect(open({ promptFor: 'u2' })?.askedOf).toBe('u2')
  })

  it('is over once the decision set the work going', () => {
    expect(open(decided, { resumableTurn: { turnId: REPLY } })).toBeNull()
    expect(open(decided, { isRecoveryPending: true })).toBeNull()
  })

  it('is stalled when nothing followed the decision', () => {
    expect(open(decided)?.stalledOn).toBe('Declined')
  })

  it('is gone once the person wrote on instead', () => {
    const messages = [question, approval, { ...question, id: 'q2' }]
    expect(open({}, { currentConversation: { id: CHAT, messages } })).toBeNull()
  })
})
