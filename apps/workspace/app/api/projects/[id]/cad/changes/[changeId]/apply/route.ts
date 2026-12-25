import { apiRoute, parseOptionalJsonBody } from '@/lib/api/handler'
import { applyChange } from '@/lib/cad/change-service'
import { cadApplyRequestSchema } from '@/lib/cad/wire'

export const POST = apiRoute<{ id: string; changeId: string }>(
  async ({ session, params, request }) =>
    applyChange(session, params.id, params.changeId, await parseOptionalJsonBody(request, cadApplyRequestSchema)),
  { authz: { enforcedBy: 'applyChange (cad-connector flag + project:edit)' } }
)
