import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { runJobNow } from '@/lib/jobs/service'
import { runTaskBodySchema } from '@/lib/tasks/grounding'

type Params = { id: string; taskId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const body = request.headers.get('content-type')?.includes('application/json')
      ? await parseJsonBody(request, runTaskBodySchema)
      : runTaskBodySchema.parse({})
    return runJobNow(session, params.id, params.taskId, body)
  },
  {
    authz: {
      enforcedBy: 'runJobNow (requireProjectAccess project:edit, project:skills:manage for a scheduled task)',
    },
  }
)
