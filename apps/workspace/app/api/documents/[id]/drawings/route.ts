import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { drawOnPlan, listPlanDrawings, saveOwnDrawing } from '@/lib/plan-drawings/service'
import { drawRequestSchema, listDrawingsQuerySchema, saveDrawingRequestSchema } from '@/lib/plan-drawings/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => listPlanDrawings(session, params.id, parseQuery(request, listDrawingsQuerySchema)),
  { authz: { enforcedBy: 'listPlanDrawings -> getAccessibleDocument (read); older plans only as loadRevisionLinks shows them' } }
)

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => drawOnPlan(session, params.id, await parseJsonBody(request, drawRequestSchema)),
  { authz: { enforcedBy: 'drawOnPlan -> getAccessibleDocument (project:documents:write)' }, status: 201 }
)

export const PUT = apiRoute<Params>(
  async ({ session, request, params }) => saveOwnDrawing(session, params.id, await parseJsonBody(request, saveDrawingRequestSchema)),
  { authz: { enforcedBy: 'saveOwnDrawing -> getAccessibleDocument (project:documents:write); only the caller’s own drawings' } }
)
