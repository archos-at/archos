import type { Translator } from '@/i18n/translate'
import { inboxTypePresentation, type InboxItemView } from '@/lib/inbox/types'

const REASONS: Record<string, { key: string; actor: boolean }> = {
  annotationAssigned: { key: 'assigned', actor: true },
  annotationMentioned: { key: 'mentioned', actor: true },
  documentMentioned: { key: 'mentioned', actor: true },
  agentAsksYou: { key: 'asks', actor: false },
  mentionRequested: { key: 'input', actor: true },
  documentReviewRequested: { key: 'approval', actor: true },
  decisionConfirmRequested: { key: 'confirmation', actor: true },
  drawingReviewRequested: { key: 'review', actor: true },
}

const ASKS_IF_OVER: ReadonlySet<string | null> = new Set(['said_over', 'whether_over'])

export const asksIfOver = (item: InboxItemView): boolean => item.type === 'decision.confirm_requested' && ASKS_IF_OVER.has(item.variant)

/** Their title already says who wrote and why. */
const SAYS_WHY_ITSELF: ReadonlySet<string | null> = new Set(['reminder', 'returned', ...ASKS_IF_OVER])

export function inboxReason(item: InboxItemView, t: Translator): string | null {
  if (item.type === 'decision.confirm_requested' && SAYS_WHY_ITSELF.has(item.variant)) return null
  const i18nKey = inboxTypePresentation(item.type)?.i18nKey
  const reason = i18nKey ? REASONS[i18nKey] : undefined
  if (!reason) return null
  const who =
    reason.actor && !item.actorName
      ? t(`inbox.reason.${reason.key}NoActor`)
      : t(`inbox.reason.${reason.key}`, { actor: item.actorName ?? '' })
  const markNumber = item.resourceType === 'document' && item.type !== 'document.review_requested' && item.type !== 'drawing_review.response_requested' ? item.related : null
  return markNumber ? `${who} · ${t('inbox.reason.mark', { number: markNumber })}` : who
}
