import 'server-only'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'

const NOTICE = 'file_server.connected_by_link' as const

/** They were not there when it happened, and a link can reach somebody it was not meant for. */
export function tellWhoMadeTheLink({ id, organizationId, name, connectedBy, connectedAt }: FileServer): Promise<void> {
  const anchorId = `${id}:${connectedAt.toISOString()}`
  return bestEffortInbox('that a link connected a server', organizationId, () =>
    emitInboxItems([
      {
        organizationId,
        recipientUserId: connectedBy,
        type: NOTICE,
        resourceType: 'organization',
        resourceId: organizationId,
        anchorId,
        actorUserId: null,
        groupKey: inboxGroupKey(NOTICE, 'organization', organizationId, anchorId),
        payload: { subject: name, excerpt: null },
      },
    ])
  )
}
