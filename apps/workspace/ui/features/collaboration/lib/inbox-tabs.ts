import type { InboxListFilter } from '@/lib/inbox/types'

/** The desk is what is open; the two shelves hold what was put away for later or for good. */
export type InboxShelf = 'later' | 'done'

export const SHELF_FILTER: Record<InboxShelf, InboxListFilter> = { later: 'later', done: 'done' }

/** Names that stand in links people have kept. The former lists of the desk open the desk. */
const FORMER_NAMES: Readonly<Record<string, InboxShelf>> = { later: 'later', done: 'done', archived: 'done' }

export function inboxShelfOf(value: string | null | undefined): InboxShelf | null {
  return FORMER_NAMES[value ?? ''] ?? null
}

export const INBOX_RULES_PARAM = 'rules'
