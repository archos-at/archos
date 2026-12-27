import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { getLocale } from '@/i18n/server'
import { deleteJob, getJob, updateJob } from '@/lib/jobs/service'
import { patchJobSchema } from '@/lib/jobs/types'

type Params = { id: string; taskId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return getJob(session, params.id, params.taskId)
  },
  {
    authz: {
      enforcedBy: 'getJob (requireProjectAccess project:view)',
    },
  }
)

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const patch = await parseJsonBody(request, patchJobSchema)
    return updateJob(session, params.id, params.taskId, patch, await getLocale())
  },
  {
    authz: {
      enforcedBy: 'updateJob (requireProjectAccess project:skills:manage)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    await deleteJob(session, params.id, params.taskId)
  },
  {
    authz: {
      enforcedBy: 'deleteJob (requireProjectAccess project:skills:manage)',
    },
  }
)
