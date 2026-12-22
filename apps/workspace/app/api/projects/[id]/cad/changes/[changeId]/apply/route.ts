import { apiRoute } from '@/lib/api/handler'
import { applyChange } from '@/lib/cad/model-service'

export const POST = apiRoute<{ id: string; changeId: string }>(({ session, params }) => applyChange(session, params.id, params.changeId), {
  authz: { enforcedBy: 'applyChange (cad-connector flag + project:edit)' },
})
