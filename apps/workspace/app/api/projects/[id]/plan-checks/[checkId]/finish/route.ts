import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { finishPlanCheck } from '@/lib/plan-checks/service'
import { finishPlanCheckRequestSchema } from '@/lib/plan-checks/wire'

type Params = { id: string; checkId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { summary } = await parseJsonBody(request, finishPlanCheckRequestSchema)
    return finishPlanCheck(session, params.id, params.checkId, summary)
  },
  { authz: { enforcedBy: 'finishPlanCheck (requireProjectAccess project:chat or project:edit)' } }
)
