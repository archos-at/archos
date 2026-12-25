import { FEEDBACK_REASON_FILTERS, type FeedbackReasonFilter } from '@/lib/feedback/filters'
import type { AnswerFeedbackHealthView, FeedbackTurnView } from '@/lib/feedback/service'

export const FEEDBACK_REASONS = FEEDBACK_REASON_FILTERS
export type FeedbackReason = FeedbackReasonFilter

export const MIN_RATE_VOTES = 5

export type FeedbackHealthTurn = Omit<FeedbackTurnView, 'createdAt'> & { createdAt: string }

export type FeedbackHealthResponse = Omit<AnswerFeedbackHealthView, 'turns'> & { turns: FeedbackHealthTurn[] }

export const formatCount = (value: number, locale: string, decimals = 0): string =>
  value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })

export const orgLabel = (row: {
  organizationId: string
  organizationName?: string | null
}): string => row.organizationName?.trim() || row.organizationId

export function excerpt(value: string | null | undefined, max = 180): string | null {
  if (!value) return null
  const flat = value.replace(/\s+/g, ' ').trim()
  if (!flat) return null
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
