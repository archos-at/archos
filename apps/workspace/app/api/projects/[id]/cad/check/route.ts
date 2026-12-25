import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { exportModel } from '@/lib/cad/export-service'
import { cadCheckInputSchema } from '@/lib/cad/wire'
import { BIM_EXPORT_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => exportModel(session, params.id, 'check', await parseJsonBody(request, cadCheckInputSchema), request),
  { authz: { enforcedBy: 'exportModel (cad-connector flag + project:view)' }, limits: { rule: BIM_EXPORT_LIMIT } }
)
