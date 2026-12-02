import { apiRoute } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { runJobNow } from '@/lib/jobs/service'

type Params = { id: string; taskId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return runJobNow(session, params.id, params.taskId)
  },
  {
    authz: {
      enforcedBy: 'runJobNow (requireProjectAccess project:skills:manage)',
    },
  }
)
