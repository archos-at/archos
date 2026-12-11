import { isGuestId } from '@/lib/drawing-reviews/wire'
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

export const answerOutdated = (error: unknown): boolean =>
  error instanceof AnnotationRequestError && error.reason === ANSWER_REFUSAL.versionChanged

export function answerSetBy(error: unknown): { id: string; number: number } | null {
  if (!(error instanceof AnnotationRequestError) || error.reason !== ANSWER_REFUSAL.alreadySet) return null
  const { annotationId, number } = error.details ?? {}
  return typeof annotationId === 'string' && typeof number === 'number' ? { id: annotationId, number } : null
}

export function peopleToMention<Person extends { personId: string }>(people: readonly Person[], answer: boolean): readonly Person[] {
  return answer ? people.filter((person) => !isGuestId(person.personId)) : people
}
