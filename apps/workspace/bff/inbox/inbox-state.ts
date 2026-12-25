import { INBOX_ITEM_TYPES, type InboxItemType } from './inbox-vocabulary'
import type { InboxItemView } from './types'

/** The four places an item can be. It is always in exactly one, and `placeOf` is the only thing that says which. */
export const INBOX_PLACES = ['todo', 'news', 'later', 'done'] as const
export type InboxPlace = (typeof INBOX_PLACES)[number]

/** `inbox-item-predicates.ts` says the same to the database, and `inbox-state.integration.spec.ts` holds the two together. */
export interface InboxPlaceFacts {
  actionable: boolean
  over: boolean
  snoozedUntil: Date | string | null | undefined
}

export function placeOf({ actionable, over, snoozedUntil }: InboxPlaceFacts, now: Date = new Date()): InboxPlace {
  if (over) return 'done'
  if (snoozedUntil && new Date(snoozedUntil).getTime() > now.getTime()) return 'later'
  return actionable ? 'todo' : 'news'
}

type PlacedItem = Pick<InboxItemView, 'type' | 'actionable' | 'archived' | 'state' | 'snoozedUntil'>

export function placeOfItem(item: PlacedItem, now?: Date): InboxPlace {
  const over = item.archived || item.state === 'resolved' || item.state === 'inert'
  return placeOf({ actionable: item.actionable, over, snoozedUntil: item.snoozedUntil }, now)
}

export const INBOX_MOVES = ['finish', 'postpone', 'bring-back'] as const
export type InboxMove = (typeof INBOX_MOVES)[number]

const MOVES_FROM: Readonly<Record<InboxPlace, readonly InboxMove[]>> = {
  todo: ['finish', 'postpone'],
  news: ['finish', 'postpone'],
  later: ['finish', 'postpone', 'bring-back'],
  done: ['bring-back'],
}

/** What was settled where it came from, or is gone, stays done: only what the person put away comes back. */
export function movesFor(item: PlacedItem): readonly InboxMove[] {
  if (item.state === 'resolved' || item.state === 'inert') return []
  const moves = MOVES_FROM[placeOfItem(item)]
  return NEVER_PUT_AWAY.includes(item.type) ? moves.filter((move) => move !== 'finish') : moves
}

export type InboxSettledBy = 'answer' | 'completion' | 'decision' | 'remedy' | 'finish'

export const INBOX_SETTLED_BY: Partial<Record<InboxItemType, InboxSettledBy>> = {
  'mention.requested': 'answer',
  'annotation.mentioned': 'answer',
  'agent.asks_you': 'answer',
  'task_run.waiting': 'answer',
  'annotation.assigned_to_you': 'completion',
  'document.review_requested': 'decision',
  'drawing_review.response_requested': 'answer',
  'decision.confirm_requested': 'decision',
  'document.quarantined': 'decision',
  'document.release_requested': 'decision',
  'agent.proposal_waiting': 'decision',
  'agent.intake_ready': 'decision',
  'office_shelf.norm_suggested': 'decision',
  'inbound_mail.waiting': 'decision',
  'inbound_mail.expiring': 'decision',
  'inbound_mail.held': 'decision',
  'inbound_mail.filing_failed': 'remedy',
  'inbound_mail.cap_reached': 'remedy',
  'mail_thread.follow_expiring': 'remedy',
  'base_knowledge.new_edition': 'remedy',
  'document.mentioned': 'finish',
}

/** Putting these away would read as an answer that nobody gave: they end only where they are settled. */
export const NEVER_PUT_AWAY: readonly InboxItemType[] = ['decision.confirm_requested']

export const ENDED_BY_READER: readonly InboxItemType[] = INBOX_ITEM_TYPES.filter((type) => INBOX_SETTLED_BY[type] === 'finish')

export const SNOOZE_MAX_DAYS = 365
