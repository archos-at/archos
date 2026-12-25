import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { readDecisionTopics, renameDecisionTopic } from '@/lib/project-decisions/topics'
import { renameDecisionTopicSchema } from '@/lib/project-decisions/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readDecisionTopics(session, params.id), {
  authz: { enforcedBy: 'readDecisionTopics (requireProjectAccess project:view; other projects through listProjects)' },
})

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => renameDecisionTopic(session, params.id, await parseJsonBody(request, renameDecisionTopicSchema)),
  { authz: { enforcedBy: 'renameDecisionTopic (requireProjectAccess project:documents:write, project lead only)' } }
)
