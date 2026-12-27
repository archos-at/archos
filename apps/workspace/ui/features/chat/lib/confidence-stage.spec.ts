/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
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

  const storedBesideNothingChecked = (capped?: 'law_unsettled') =>
    mapServerMessageToChatMessage({
      id: 'answer-1',
      role: 'assistant',
      content: 'Es ist nichts offen.',
      createdAt: AT.toISOString(),
      metadata: {
        stages: {
          confidence: {
            answerConfidence: capped ? 'medium' : 'high',
            ...(capped && { answerConfidenceCappedReason: capped }),
            confidenceCheck: { status: 'judged', level: 'high', findings: [], sourcesChecked: 0 },
          },
        },
      },
    })!

  it('shows no level an old check stored for an answer it checked nothing in', () => {
    const mapped = storedBesideNothingChecked()
    expect(mapped.answerConfidence).toBeUndefined()
    expect(mapped.confidenceCheck).toEqual({ status: 'judged', findings: [], sourcesChecked: 0 })
  })

  it('keeps the level something else than the check held down', () => {
    expect(storedBesideNothingChecked('law_unsettled').answerConfidence).toBe('medium')
  })

  it('leaves an answer that was never graded alone', () => {
    const { confidencePending: _pending, ...ungraded } = answer
    expect(settleStoredConfidence(ungraded, false)).toBe(ungraded)
  })
})
