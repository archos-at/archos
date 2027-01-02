import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { revealFile } from '@/lib/cad/change-service'
import { cadRevealRequestSchema } from '@/lib/cad/wire'
import { CAD_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string; changeId: string }>(
  async ({ session, params, request }) =>
    revealFile(session, params.id, params.changeId, (await parseJsonBody(request, cadRevealRequestSchema)).what, request.signal),
  { authz: { enforcedBy: 'revealFile (cad-connector flag + project:view)' }, limits: { rule: CAD_CALL_LIMIT } }
)
