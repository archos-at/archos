import { ENDED_BY_READER } from '@/lib/inbox/inbox-state'
import type { InboxItemView } from '@/lib/inbox/types'

export function isOpenRequest(item: InboxItemView): boolean {
  return item.actionable && item.state !== 'resolved' && item.state !== 'inert' && !item.archived
}

export const outlastsDone = (item: InboxItemView): boolean => isOpenRequest(item) && !ENDED_BY_READER.includes(item.type)
