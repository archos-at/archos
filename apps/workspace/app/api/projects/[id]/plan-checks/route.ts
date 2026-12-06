import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { createPlanCheck, listProjectPlanChecks } from '@/lib/plan-checks/service'
import { createPlanCheckRequestSchema, planCheckListQuerySchema } from '@/lib/plan-checks/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) =>
    listProjectPlanChecks(session, params.id, parseQuery(request, planCheckListQuerySchema)),
  { authz: { enforcedBy: 'listProjectPlanChecks (requireProjectAccess project:view)' } }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const check = await createPlanCheck(session, params.id, await parseJsonBody(request, createPlanCheckRequestSchema))
    return Response.json(check, { status: 201 })
  },
  { authz: { enforcedBy: 'createPlanCheck (requireProjectAccess project:chat or project:edit)' } }
)
