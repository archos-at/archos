import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { recordPlanCheckPoints } from '@/lib/plan-checks/service'
import { recordPointsRequestSchema } from '@/lib/plan-checks/wire'

type Params = { id: string; checkId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    recordPlanCheckPoints(session, params.id, params.checkId, await parseJsonBody(request, recordPointsRequestSchema)),
  { authz: { enforcedBy: 'recordPlanCheckPoints (requireProjectAccess project:chat or project:edit)' } }
)
