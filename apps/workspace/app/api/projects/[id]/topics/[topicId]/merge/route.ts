import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectTopicMergeSchema } from '@/lib/project-topics/project-topics-wire'
import { mergeProjectTopic } from '@/lib/project-topics/service'

export const POST = apiRoute<{ id: string; topicId: string }>(
  async ({ session, params, request }) =>
    mergeProjectTopic(session, params.id, params.topicId, await parseJsonBody(request, projectTopicMergeSchema), request),
  { authz: { enforcedBy: 'mergeProjectTopic (requireProjectAccess project:documents:write | project:edit)' } }
)
