import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { checkRequirement } from '@/lib/requirements/check'
import { requirementCheckBodySchema } from '@/lib/requirements/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => checkRequirement(session, params.id, await parseJsonBody(request, requirementCheckBodySchema)),
  { authz: { enforcedBy: 'checkRequirement (requireProjectAccess project:view)' } },
)
