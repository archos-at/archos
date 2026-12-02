import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { getPlanCheck, updatePlanCheck } from '@/lib/plan-checks/service'
import { updatePlanCheckRequestSchema } from '@/lib/plan-checks/wire'

type Params = { id: string; checkId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getPlanCheck(session, params.id, params.checkId),
  { authz: { enforcedBy: 'getPlanCheck (requireProjectAccess project:view)' } }
)

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) =>
    updatePlanCheck(session, params.id, params.checkId, await parseJsonBody(request, updatePlanCheckRequestSchema)),
  { authz: { enforcedBy: 'updatePlanCheck (requireProjectAccess project:chat or project:edit)' } }
)
