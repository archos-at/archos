import type { InboxItemType, InboxItemView } from './types'

/** What the office's agent proposed and nobody took up for this long lies there; it no longer waits. The database says the same in `isStaleRow`. */
export const STALE_AFTER_DAYS = 14

export const GOES_STALE: readonly InboxItemType[] = ['agent.proposal_waiting']

const DAY_MS = 86_400_000

export function isStale({ type, dueOn, updatedAt }: Pick<InboxItemView, 'type' | 'dueOn' | 'updatedAt'>, now: number = Date.now()): boolean {
  return GOES_STALE.includes(type) && !dueOn && now - Date.parse(updatedAt) > STALE_AFTER_DAYS * DAY_MS
}
