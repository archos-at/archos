import { apiRoute } from '@/lib/api/handler'
import { revertChange } from '@/lib/cad/change-service'

export const POST = apiRoute<{ id: string; changeId: string }>(({ session, params }) => revertChange(session, params.id, params.changeId), {
  authz: { enforcedBy: 'revertChange (cad-connector flag + project:edit)' },
})
