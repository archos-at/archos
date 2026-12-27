import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { reviewTask } from '@/lib/tasks/review'
import { toTaskRunViews } from '@/lib/tasks/service'
import { appReviewTaskSchema } from '@/lib/tasks/types'

type Params = { id: string; runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const input = await parseJsonBody(request, appReviewTaskSchema)
    const reviewed = await reviewTask(session, params.id, params.runId, input, request)
    const [run] = await toTaskRunViews(session, params.id, [reviewed])
    return { run }
  },
  {
    authz: {
      enforcedBy: 'reviewTask (requireProjectAccess project:edit)',
    },
  }
)
