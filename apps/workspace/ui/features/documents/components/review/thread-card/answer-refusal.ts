import { AnnotationRequestError } from '@/lib/annotations/client'
import { ANSWER_REFUSAL } from '@/lib/annotations/answer-annotation-wire'

const ANSWER_REFUSAL_COPY = {
  [ANSWER_REFUSAL.noPlace]: 'review.answerDraft.noPlace',
  [ANSWER_REFUSAL.noText]: 'review.answerDraft.noText',
  [ANSWER_REFUSAL.versionChanged]: 'review.answerDraft.versionChanged',
  [ANSWER_REFUSAL.alreadySet]: 'review.answerDraft.alreadySet',
} as const

const isAnswerRefusal = (reason: string | null): reason is keyof typeof ANSWER_REFUSAL_COPY =>
  reason !== null && reason in ANSWER_REFUSAL_COPY

export const answerRefusalOf = (error: unknown) =>
  error instanceof AnnotationRequestError && isAnswerRefusal(error.reason) ? ANSWER_REFUSAL_COPY[error.reason] : null
