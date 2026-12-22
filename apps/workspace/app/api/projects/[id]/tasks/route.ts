import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { getLocale } from '@/i18n/server'
import { createJob, listJobs } from '@/lib/jobs/service'
import { createJobSchema } from '@/lib/jobs/types'
import { taskListQuerySchema } from '@/lib/tasks/task-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return listJobs(session, params.id, parseQuery(request, taskListQuerySchema))
  },
  {
    authz: {
      enforcedBy: 'listJobs (requireProjectAccess project:view)',
    },
  }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const input = await parseJsonBody(request, createJobSchema)
    const task = await createJob(session, params.id, input, await getLocale())
    return Response.json({ task }, { status: 201 })
  },
  {
    authz: {
      enforcedBy: 'createJob (requireProjectAccess project:skills:manage)',
    },
  }
)
