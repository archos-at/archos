import { apiRoute, parseQuery } from '@/lib/api/handler'
import {
  FEATURE_FLAGS,
  requireFeature,
  requireAutomationEnabled,
} from '@/lib/authz/feature-flags'
import { officeSince } from '@/lib/organizations/office-since'
import { listTaskRunViews } from '@/lib/tasks/service'
import { taskRunListQuerySchema } from '@/lib/tasks/task-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const query = parseQuery(request, taskRunListQuerySchema)
    const gated =
      query.kind === 'deep-research'
        ? requireFeature(session, FEATURE_FLAGS.deepResearch)
        : requireAutomationEnabled(session)
    if (gated) return gated
    return listTaskRunViews(session, params.id, { ...query, since: await officeSince(session.organizationId, query.since) })
  },
  {
    authz: {
      enforcedBy: 'listTaskRunViews -> listTaskRuns (requireProjectAccess project:view)',
    },
  }
)
