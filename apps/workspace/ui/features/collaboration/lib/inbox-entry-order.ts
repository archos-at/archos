import type { InboxItemView } from '@/lib/inbox/types'
import { markOf } from '../hooks/use-inbox-mark'
import { dueDayOf } from './inbox-due'

const UNDATED = '9999-12-31'

/** What is due first, the overdue before the rest; then the undated, newest first. The server pages in the same order. */
export function earliestDueFirst(items: readonly InboxItemView[]): InboxItemView[] {
  const dueOf = (item: InboxItemView): string => dueDayOf(item) ?? UNDATED
  return [...items].sort(
    (a, b) => dueOf(a).localeCompare(dueOf(b)) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id.localeCompare(a.id)
  )
}

export function sameDocumentAs(entries: readonly InboxItemView[], item: InboxItemView): InboxItemView[] {
  if (!markOf(item)) return []
  const at = entries.findIndex((entry) => entry.id === item.id)
  const ordered = at < 0 ? entries : [...entries.slice(at + 1), ...entries.slice(0, at)]
  return ordered.filter((entry) => entry.id !== item.id && markOf(entry)?.documentId === item.resourceId)
}

export function nextAfterLeaving(entries: readonly InboxItemView[], itemId: string): InboxItemView | null {
  const at = entries.findIndex((entry) => entry.id === itemId)
  if (at < 0) return null
  const left = entries[at]
  const onSameDocument = sameDocumentAs(entries, left)[0]
  if (onSameDocument) return onSameDocument
  const rest = entries.filter((entry) => entry.id !== itemId)
  return rest[Math.min(at, rest.length - 1)] ?? null
}
