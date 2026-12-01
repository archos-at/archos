import { apiRoute, parseQuery } from '@/lib/api/handler'
import {
  FEATURE_FLAGS,
  requireFeature,
  requireSkillsEnabled,
  requireTaskAutomationEnabled,
} from '@/lib/authz/feature-flags'
import { listTaskRunViews } from '@/lib/tasks/service'
import { taskRunListQuerySchema } from '@/lib/tasks/task-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const query = parseQuery(request, taskRunListQuerySchema)
    const gated =
      query.kind === 'deep-research'
        ? requireFeature(session, FEATURE_FLAGS.deepResearch)
        : query.taskId
          ? requireSkillsEnabled(session)
          : (requireSkillsEnabled(session) ?? requireTaskAutomationEnabled(session))
    if (gated) return gated
    return listTaskRunViews(session, params.id, query)
  },
  {
    authz: {
      enforcedBy: 'listTaskRunViews -> listTaskRuns (requireProjectAccess project:view)',
    },
  }
)
