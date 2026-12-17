import type { ConfidenceCheck } from '@/lib/conversations/confidence-check'
import type { StoredConfidenceStage } from '@/lib/conversations/message-stages'
import type { ChatMessage } from '../types'

export const CONFIDENCE_PENDING_MS = 2 * 60_000

const UNAVAILABLE: ConfidenceCheck = { status: 'unavailable', findings: [] }

type ConfidenceFields = Pick<
  ChatMessage,
  | 'answerConfidence'
  | 'answerConfidenceCappedReason'
  | 'answerConfidenceVersion'
  | 'confidenceCheck'
  | 'confidencePending'
>

export const landedConfidence = (stage: StoredConfidenceStage): ConfidenceFields => ({
  answerConfidence: stage.answerConfidence,
  answerConfidenceCappedReason: stage.answerConfidenceCappedReason,
  answerConfidenceVersion: stage.answerConfidenceVersion,
  confidenceCheck: stage.confidenceCheck,
  confidencePending: undefined,
})

export const unavailableConfidence = (): ConfidenceFields => ({
  answerConfidence: undefined,
  answerConfidenceCappedReason: undefined,
  answerConfidenceVersion: undefined,
  confidenceCheck: UNAVAILABLE,
  confidencePending: undefined,
})

const defined = (fields: ConfidenceFields): Partial<ChatMessage> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const withFields = (message: ChatMessage, fields: ConfidenceFields): ChatMessage => {
  const next: ChatMessage = { ...message }
  for (const key of Object.keys(fields) as (keyof ConfidenceFields)[]) delete next[key]
  return { ...next, ...defined(fields) }
}

export const settleStoredConfidence = (
  message: ChatMessage,
  now: number = Date.now()
): ChatMessage => {
  if (message.stages?.confidence)
    return withFields(message, landedConfidence(message.stages.confidence))
  if (!message.confidencePending) return message
  if (message.confidenceCheck) {
    const { confidencePending: _stale, ...landed } = message
    return landed
  }
  if (now - message.timestamp.getTime() < CONFIDENCE_PENDING_MS) return message
  return withFields(message, unavailableConfidence())
}
