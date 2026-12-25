import { apiRoute, parseQuery } from '@/lib/api/handler'
import { listInbox } from '@/lib/inbox/service'
import { inboxListQuerySchema } from '@/lib/inbox/inbox-wire'
import { officeSince } from '@/lib/organizations/office-since'

export const GET = apiRoute(
  async ({ session, request }) => {
    const { filter, cursor, type, projectId, since, limit } = parseQuery(request, inboxListQuerySchema)
    return listInbox(session, {
      filter: filter ?? 'all',
      cursor,
      type,
      projectId,
      since: await officeSince(session.organizationId, since),
      limit,
    })
  },
  { authz: { enforcedBy: 'listInbox (rows are keyed to session.userId)' } }
)
