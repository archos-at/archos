import { apiRoute } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { listTaskTemplates } from '@/lib/task-templates/service'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    return listTaskTemplates(session, params.id)
  },
  {
    authz: {
      enforcedBy: 'listTaskTemplates (requireProjectAccess project:view)',
    },
  }
)
