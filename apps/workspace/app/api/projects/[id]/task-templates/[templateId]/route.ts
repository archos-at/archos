import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { deleteTaskTemplate, editTaskTemplate } from '@/lib/task-templates/service'
import { editTemplateSchema } from '@/lib/task-templates/wire'

type Params = { id: string; templateId: string }

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    const input = await parseJsonBody(request, editTemplateSchema)
    return editTaskTemplate(session, params.id, params.templateId, input)
  },
  {
    authz: {
      enforcedBy: 'editTaskTemplate (requireProjectAccess project:view, then its author or org:skills:manage)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireAutomationEnabled(session)
    if (gated) return gated
    await deleteTaskTemplate(session, params.id, params.templateId)
  },
  {
    authz: {
      enforcedBy: 'deleteTaskTemplate (requireProjectAccess project:view, then its author or org:skills:manage)',
    },
  }
)
