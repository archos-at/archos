import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { saveTaskAsTemplate } from '@/lib/task-templates/service'
import { saveAsTemplateSchema } from '@/lib/task-templates/wire'

type Params = { id: string; taskId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const input = await parseJsonBody(request, saveAsTemplateSchema)
    return saveTaskAsTemplate(session, params.id, params.taskId, input)
  },
  {
    authz: {
      enforcedBy: 'saveTaskAsTemplate (requireProjectAccess project:skills:manage)',
    },
  }
)
