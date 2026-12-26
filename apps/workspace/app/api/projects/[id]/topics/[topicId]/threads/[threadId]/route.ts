import { apiRoute } from '@/lib/api/handler'
import { linkTopicThread, unlinkTopicThread } from '@/lib/project-topics/service'

type Params = { id: string; topicId: string; threadId: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => {
    await linkTopicThread(session, params.id, params.topicId, params.threadId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'linkTopicThread (requireProjectAccess project:documents:write | project:edit; the thread must be visible)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    await unlinkTopicThread(session, params.id, params.topicId, params.threadId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'unlinkTopicThread (requireProjectAccess project:documents:write | project:edit; the thread must be visible)' } }
)
