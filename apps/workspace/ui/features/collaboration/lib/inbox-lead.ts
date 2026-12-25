import type { InboxItemType, InboxItemView } from '@/lib/inbox/types'

/** Where the excerpt is what someone asked or said. Everywhere else it is a list of files, a comment or a detail. */
const IN_THEIR_WORDS: ReadonlySet<string> = new Set<InboxItemType>([
  'mention.requested',
  'annotation.assigned_to_you',
  'annotation.mentioned',
  'document.mentioned',
  'agent.asks_you',
  'conversation.activity',
  'feedback.submitted',
])

/** The first line is what the reader has to know: the question itself, or else what happened. The other one follows it. */
export function leadOf(item: InboxItemView, title: string): { lead: string; detail: string | null } {
  if (!item.excerpt) return { lead: title, detail: null }
  return IN_THEIR_WORDS.has(item.type) ? { lead: item.excerpt, detail: title } : { lead: title, detail: item.excerpt }
}

export type InboxVerb = 'answer' | 'decide' | 'settle' | 'look'

const VERB: Partial<Record<string, InboxVerb>> = {
  'mention.requested': 'answer',
  'annotation.mentioned': 'answer',
  'agent.asks_you': 'answer',
  'task_run.waiting': 'answer',
  'drawing_review.response_requested': 'answer',
  'document.review_requested': 'decide',
  'agent.proposal_waiting': 'decide',
  'office_shelf.norm_suggested': 'decide',
  'document.release_requested': 'decide',
  'document.quarantined': 'decide',
  'annotation.assigned_to_you': 'settle',
}

export const verbOf = (item: InboxItemView): InboxVerb => VERB[item.type] ?? 'look'
