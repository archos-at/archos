import { apiRoute } from '@/lib/api/handler'
import { deletePlanDrawing } from '@/lib/plan-drawings/service'

type Params = { id: string; drawingId: string }

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => {
    await deletePlanDrawing(session, params.id, params.drawingId)
    return { deleted: true }
  },
  { authz: { enforcedBy: 'deletePlanDrawing -> getAccessibleDocument (project:documents:write), the author or an agent’s drawing' } }
)
