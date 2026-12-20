import { apiRoute, parseQuery } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { listTaskTemplates } from '@/lib/task-templates/service'
import { templateListQuerySchema } from '@/lib/task-templates/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return listTaskTemplates(session, params.id, parseQuery(request, templateListQuerySchema))
  },
  {
    authz: {
      enforcedBy: 'listTaskTemplates (requireProjectAccess project:view)',
    },
  }
)
