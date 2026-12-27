import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { setAttached } from '@/lib/project-decisions/service'
import { setAttachedSchema } from '@/lib/project-decisions/wire'

type Params = { id: string; decisionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => setAttached(session, params.id, params.decisionId, await parseJsonBody(request, setAttachedSchema)),
  { authz: { enforcedBy: 'setAttached (requireProjectAccess project:documents:write; getAccessibleDocument on each one attached; taking off by who attached it, who confirmed it or project:manage)' } }
)
