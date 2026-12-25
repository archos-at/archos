import { levelStands, type ConfidenceCheck } from '@/lib/conversations/confidence-check'
import type { StoredConfidenceStage } from '@/lib/conversations/message-stages'
import type { ChatMessage } from '../types'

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

const withoutUncheckedLevel = (message: ChatMessage): ChatMessage => {
  if (levelStands(message.confidenceCheck, message.answerConfidenceCappedReason)) return message
  const { answerConfidence: _unchecked, ...rest } = message
  return rest
}

const defined = (fields: ConfidenceFields): Partial<ChatMessage> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const withFields = (message: ChatMessage, fields: ConfidenceFields): ChatMessage => {
  const next: ChatMessage = { ...message }
  for (const key of Object.keys(fields) as (keyof ConfidenceFields)[]) delete next[key]
  return { ...next, ...defined(fields) }
}

export const settleStoredConfidence = (
  message: ChatMessage,
  mayStillLand: boolean
): ChatMessage => {
  if (message.stages?.confidence)
    return withFields(message, landedConfidence(message.stages.confidence))
  if (!message.confidencePending) return withoutUncheckedLevel(message)
  if (message.confidenceCheck) {
    const { confidencePending: _stale, ...landed } = message
    return landed
  }
  if (mayStillLand) return message
  return withFields(message, unavailableConfidence())
}
