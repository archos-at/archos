import { apiRoute } from '@/lib/api/handler'
import { getTopicMailText } from '@/lib/project-topics/agreements'
import { linkTopicEntry, unlinkTopicEntry } from '@/lib/project-topics/service'

type Params = { id: string; topicId: string; entryId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => getTopicMailText(session, params.id, params.topicId, params.entryId), {
  authz: { enforcedBy: 'getTopicMailText (requireProjectAccess project:view; the mail must be under the topic and its thread visible)' },
})

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => {
    await linkTopicEntry(session, params.id, params.topicId, params.entryId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'linkTopicEntry (requireProjectAccess project:documents:write | project:edit; the mail thread must be visible)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    await unlinkTopicEntry(session, params.id, params.topicId, params.entryId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'unlinkTopicEntry (requireProjectAccess project:documents:write | project:edit; the mail thread must be visible)' } }
)
