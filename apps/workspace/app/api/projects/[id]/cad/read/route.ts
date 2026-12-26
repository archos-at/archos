import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { readCad } from '@/lib/cad/read-service'
import { cadReadInputSchema } from '@/lib/cad/wire'
import { CAD_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => readCad(session, params.id, await parseJsonBody(request, cadReadInputSchema), request.signal),
  { authz: { enforcedBy: 'readCad (cad-connector flag + project:view)' }, limits: { rule: CAD_CALL_LIMIT } }
)
