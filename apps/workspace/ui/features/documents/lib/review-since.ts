import { isAgentKind } from '@/lib/agent-kind'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'

export interface SinceLastVisit {
  replies: number
  responses: number
  suggestions: number
  items: number
}

const after = (at: string | null | undefined, since: number): boolean => Boolean(at) && new Date(at as string).getTime() > since

/** What others did on the sheet since the reader's visit before this one: "Since Tue: 3 replies, 1 response, 3 suggestions". */
export function sinceLastVisit(
  annotations: readonly AnnotationView[],
  people: readonly Pick<ReviewPersonView, 'personId' | 'respondedAt'>[],
  previousVisitAt: string | null,
  me: string | null
): SinceLastVisit | null {
  if (!previousVisitAt) return null
  const since = new Date(previousVisitAt).getTime()
  if (Number.isNaN(since)) return null
  const others = (by: string) => by !== me
  const replies = annotations.reduce(
    (sum, annotation) => sum + annotation.replies.filter((reply) => others(reply.createdBy) && after(reply.createdAt, since)).length,
    0
  )
  const suggestions = annotations.filter(
    (annotation) => annotation.status === 'proposed' && isAgentKind(annotation.authorKind) && after(annotation.createdAt, since)
  ).length
  const items = annotations.filter(
    (annotation) => !isAgentKind(annotation.authorKind) && annotation.kind !== 'change' && others(annotation.createdBy) && after(annotation.createdAt, since)
  ).length
  const responses = people.filter((person) => others(person.personId) && after(person.respondedAt, since)).length
  return replies + responses + suggestions + items > 0 ? { replies, responses, suggestions, items } : null
}

/** The day of a past visit as a list says it: a weekday within the last six days, else the date. */
export function visitDay(previousVisitAt: string, locale: string | undefined, now: Date = new Date()): { weekday: string } | { day: string } {
  const at = new Date(previousVisitAt)
  const days = (now.getTime() - at.getTime()) / 86_400_000
  if (days < 6) return { weekday: new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(at).replace(/\.$/, '') }
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  return { day: local }
}
