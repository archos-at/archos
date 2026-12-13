import { apiRoute } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { setJobPinned } from '@/lib/jobs/service'

type Params = { id: string; taskId: string }

export const PUT = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return setJobPinned(session, params.id, params.taskId, true)
  },
  {
    authz: {
      enforcedBy: 'setJobPinned (requireProjectAccess project:skills:manage)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return setJobPinned(session, params.id, params.taskId, false)
  },
  {
    authz: {
      enforcedBy: 'setJobPinned (requireProjectAccess project:skills:manage)',
    },
  }
)
