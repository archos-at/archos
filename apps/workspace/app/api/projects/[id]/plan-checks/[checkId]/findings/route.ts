import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { linkPlanCheckFindings } from '@/lib/plan-checks/service'
import { linkFindingsRequestSchema } from '@/lib/plan-checks/wire'

type Params = { id: string; checkId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { annotationIds } = await parseJsonBody(request, linkFindingsRequestSchema)
    return linkPlanCheckFindings(session, params.id, params.checkId, annotationIds)
  },
  { authz: { enforcedBy: 'linkPlanCheckFindings (requireProjectAccess project:chat or project:edit; each annotation read as the caller)' } }
)
