/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import { CONFIDENCE_PENDING_MS } from '@/lib/conversations/confidence-check'
import { settleStoredConfidence } from './confidence-stage'
import { mapServerMessageToChatMessage } from './server-message-mapper'

const AT = new Date('2026-12-01T09:00:00Z')
const answer: ChatMessage = {
  id: 'answer-1',
  role: 'assistant',
  content: 'Mindestens 2,50 m [1].',
  timestamp: AT,
  messageType: 'agent_response',
  confidencePending: true,
}

describe('a stored answer whose check was pending', () => {
  it('shows the level the stage stored on the message, over a pending provenance', () => {
    const mapped = mapServerMessageToChatMessage({
      id: 'answer-1',
      role: 'assistant',
      content: 'Mindestens 2,50 m [1].',
      createdAt: AT.toISOString(),
      metadata: {
        provenance: { confidencePending: true },
        stages: {
          confidence: {
            answer_confidence: 'high',
            answer_confidence_version: 2,
            confidence_check: { status: 'judged', level: 'high', findings: [] },
          },
        },
      },
    })!
    expect(mapped.confidencePending).toBeUndefined()
    expect(mapped).toMatchObject({
      answerConfidence: 'high',
      confidenceCheck: { status: 'judged', level: 'high' },
    })
  })

  it('leaves an answer that was never graded alone', () => {
    const { confidencePending: _pending, ...ungraded } = answer
    expect(settleStoredConfidence(ungraded, AT.getTime() + CONFIDENCE_PENDING_MS * 10)).toBe(
      ungraded
    )
  })
})
