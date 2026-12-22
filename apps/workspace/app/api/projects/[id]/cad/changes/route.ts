import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { previewChange } from '@/lib/cad/change-service'
import { cadChangeRequestSchema } from '@/lib/cad/wire'
import { CAD_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => previewChange(session, params.id, await parseJsonBody(request, cadChangeRequestSchema), request.signal),
  { authz: { enforcedBy: 'previewChange (cad-connector flag + project:edit)' }, limits: { rule: CAD_CALL_LIMIT }, status: 201 }
)
