import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { exportModel } from '@/lib/cad/export-service'
import { cadPublishInputSchema } from '@/lib/cad/wire'
import { BIM_EXPORT_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => exportModel(session, params.id, 'file', await parseJsonBody(request, cadPublishInputSchema), request),
  { authz: { enforcedBy: 'exportModel (cad-connector flag + project:documents:write)' }, limits: { rule: BIM_EXPORT_LIMIT } }
)
