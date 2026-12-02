import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { cancelPlanCheck } from '@/lib/plan-checks/service'
import { cancelPlanCheckRequestSchema } from '@/lib/plan-checks/wire'

type Params = { id: string; checkId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { reason } = await parseJsonBody(request, cancelPlanCheckRequestSchema)
    return cancelPlanCheck(session, params.id, params.checkId, reason ?? null)
  },
  { authz: { enforcedBy: 'cancelPlanCheck (requireProjectAccess project:chat or project:edit)' } }
)
