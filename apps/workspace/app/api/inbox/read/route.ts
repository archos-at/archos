import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { markReadSchema } from '@/lib/inbox/inbox-wire'
import { markAllRead, markAnchorItemsReadFor, markMarksSetReadFor, markRead, markRevisionReadFor } from '@/lib/inbox/service'

export const POST = apiRoute(
  async ({ session, request }) => {
    const body = await parseJsonBody(request, markReadSchema)
    if ('all' in body) return markAllRead(session)
    if ('anchorId' in body) return markAnchorItemsReadFor(session, body.resourceType, body.resourceId, body.anchorId)
    if ('marksSet' in body) return markMarksSetReadFor(session, body.resourceType, body.resourceId)
    if ('revisionOpened' in body) return markRevisionReadFor(session, body.resourceId)
    return markRead(session, body.itemIds)
  },
  {
    authz: {
      enforcedBy:
        'markRead / markAllRead / markAnchorItemsReadFor / markMarksSetReadFor / markRevisionReadFor (rows are keyed to session.userId)',
    },
  }
)
