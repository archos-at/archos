import { apiRoute } from '@/lib/api/handler'
import { startPlanCheck } from '@/lib/plan-checks/service'

type Params = { id: string; checkId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => startPlanCheck(session, params.id, params.checkId),
  { authz: { enforcedBy: 'startPlanCheck (requirePersonDecision, then requireProjectAccess project:chat or project:edit)' } }
)
