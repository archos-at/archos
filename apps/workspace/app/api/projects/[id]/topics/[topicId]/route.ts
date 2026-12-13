import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectTopicUpdateSchema } from '@/lib/project-topics/project-topics-wire'
import { changeProjectTopic, getProjectTopic, removeProjectTopic } from '@/lib/project-topics/service'

type Params = { id: string; topicId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => getProjectTopic(session, params.id, params.topicId), {
  authz: { enforcedBy: 'getProjectTopic (requireProjectAccess project:view; hidden folders filtered)' },
})

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) =>
    changeProjectTopic(session, params.id, params.topicId, await parseJsonBody(request, projectTopicUpdateSchema), request),
  { authz: { enforcedBy: 'changeProjectTopic (requireProjectAccess project:documents:write | project:edit)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    await removeProjectTopic(session, params.id, params.topicId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'removeProjectTopic (requireProjectAccess project:documents:write | project:edit)' } }
)
