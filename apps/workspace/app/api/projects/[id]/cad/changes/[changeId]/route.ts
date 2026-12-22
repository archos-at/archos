import { apiRoute } from '@/lib/api/handler'
import { getChange } from '@/lib/cad/change-service'

export const GET = apiRoute<{ id: string; changeId: string }>(({ session, params }) => getChange(session, params.id, params.changeId), {
  authz: { enforcedBy: 'getChange (cad-connector flag + project:view)' },
})
