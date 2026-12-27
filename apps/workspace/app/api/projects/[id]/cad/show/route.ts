import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { showInModel } from '@/lib/cad/show-service'
import { cadShowRequestSchema } from '@/lib/cad/show-wire'
import { CAD_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => showInModel(session, params.id, await parseJsonBody(request, cadShowRequestSchema), request.signal),
  { authz: { enforcedBy: 'showInModel (cad-connector flag + project:view)' }, limits: { rule: CAD_CALL_LIMIT } }
)
