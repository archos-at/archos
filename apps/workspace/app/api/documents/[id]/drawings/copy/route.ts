import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { copyPlanDrawings } from '@/lib/plan-drawings/service'
import { copyDrawingsRequestSchema } from '@/lib/plan-drawings/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => copyPlanDrawings(session, params.id, await parseJsonBody(request, copyDrawingsRequestSchema)),
  { authz: { enforcedBy: 'copyPlanDrawings -> getAccessibleDocument (project:documents:write on this plan, read on the one copied from)' } }
)
