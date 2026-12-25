import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectTopicCreateSchema } from '@/lib/project-topics/project-topics-wire'
import { addProjectTopic, getProjectTopics } from '@/lib/project-topics/service'

export const GET = apiRoute<{ id: string }>(async ({ session, params }) => getProjectTopics(session, params.id), {
  authz: { enforcedBy: 'getProjectTopics (requireProjectAccess project:view)' },
})

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => addProjectTopic(session, params.id, await parseJsonBody(request, projectTopicCreateSchema), request),
  { status: 201, authz: { enforcedBy: 'addProjectTopic (requireProjectAccess project:documents:write | project:edit)' } }
)
