import 'server-only'
import type { MentionRequest } from '@/lib/db/schema/mention-requests'
import { inboxGroupKey } from '@/lib/inbox/registry'
import type { InboxResolutionTarget } from '@/lib/inbox/service'

export function requestedInboxTargets(requests: MentionRequest[]): InboxResolutionTarget[] {
  return requests
    .filter((request) => request.anchorId)
    .map((request) => ({
      organizationId: request.organizationId,
      recipientUserId: request.requestedOf,
      groupKey: inboxGroupKey(
        'mention.requested',
        request.resourceType,
        request.resourceId,
        request.anchorId,
      ),
    }))
}
