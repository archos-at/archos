import 'server-only'
import { publishToUser } from '@/lib/events/bus'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, type InboxReturnPayload } from '@/lib/jobs-queue/types'
import { enqueueInboxPushes } from '@/lib/push/enqueue'
import { returnSnoozedItem } from './repository'

export async function enqueueInboxReturn(input: {
  organizationId: string
  recipientUserId: string
  itemId: string
  until: Date
}): Promise<void> {
  const { organizationId, recipientUserId, itemId, until } = input
  await enqueueJob({
    kind: 'inbox_return',
    organizationId,
    priority: BFF_JOB_PRIORITY.interactive,
    payload: { itemId, recipientUserId, until: until.toISOString() } satisfies InboxReturnPayload,
    notBefore: until,
  })
}

/** The list shows the item from its moment on without this; what this adds is that it is new again and says so. */
export async function runInboxReturn(organizationId: string, { itemId, recipientUserId, until }: InboxReturnPayload): Promise<void> {
  const row = await returnSnoozedItem(organizationId, recipientUserId, itemId, new Date(until))
  if (!row) return
  await enqueueInboxPushes([row])
  await publishToUser(recipientUserId, { kind: 'inbox.changed', pending: -1 })
}
