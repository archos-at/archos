import { apiRoute } from '@/lib/api/handler'
import { withdrawChange } from '@/lib/cad/change-service'

export const POST = apiRoute<{ id: string; changeId: string }>(({ session, params }) => withdrawChange(session, params.id, params.changeId), {
  authz: { enforcedBy: 'withdrawChange (cad-connector flag + project:edit)' },
})
