import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectTopicSplitSchema } from '@/lib/project-topics/project-topics-wire'
import { splitProjectTopic } from '@/lib/project-topics/service'

export const POST = apiRoute<{ id: string; topicId: string }>(
  async ({ session, params, request }) =>
    splitProjectTopic(session, params.id, params.topicId, await parseJsonBody(request, projectTopicSplitSchema), request),
  { status: 201, authz: { enforcedBy: 'splitProjectTopic (requireProjectAccess project:documents:write | project:edit)' } }
)
