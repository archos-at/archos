import { INBOUND_MAIL_LIST_MAX_LIMIT, type InboundMailListQuery, type InboundMailListView } from '@/lib/inbound-mail/inbound-mail-wire'
import { threadGroupsOf } from '@/lib/inbound-mail/thread-groups'
import type { InboundMailClient } from './client'

/** The first `count` mails as one page, however many requests that takes; a conversation that runs over two of them is one group. */
export async function readMailPages(
  client: Pick<InboundMailClient, 'list'>,
  projectId: string,
  query: Pick<InboundMailListQuery, 'status' | 'outcome'>,
  count: number
): Promise<InboundMailListView> {
  const first = await client.list(projectId, { ...query, limit: Math.min(count, INBOUND_MAIL_LIST_MAX_LIMIT) })
  if (first.nextCursor === null || first.items.length >= count) return first
  const items = [...first.items]
  let cursor: string | null = first.nextCursor
  while (cursor !== null && items.length < count) {
    const page: InboundMailListView = await client.list(projectId, { ...query, cursor, limit: Math.min(count - items.length, INBOUND_MAIL_LIST_MAX_LIMIT) })
    items.push(...page.items)
    cursor = page.nextCursor
  }
  const threadGroups =
    query.status === 'waiting' ? threadGroupsOf(items.map((summary) => ({ summary, order: { id: summary.id, sentAt: null, receivedAt: summary.receivedAt } }))) : []
  return { items, threadGroups, nextCursor: cursor }
}
