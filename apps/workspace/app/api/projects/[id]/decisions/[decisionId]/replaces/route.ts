import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { setReplaced } from '@/lib/project-decisions/service'
import { setReplacedSchema } from '@/lib/project-decisions/wire'

type Params = { id: string; decisionId: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => setReplaced(session, params.id, params.decisionId, await parseJsonBody(request, setReplacedSchema)),
  { authz: { enforcedBy: 'setReplaced (requireProjectAccess project:documents:write; its author, the person asked, who confirmed it or project:manage)' } }
)
