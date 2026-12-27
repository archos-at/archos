import { apiRoute } from '@/lib/api/handler'
import { removePartyAddress } from '@/lib/project-parties/service'

export const DELETE = apiRoute<{ id: string; ruleId: string }>(
  async ({ session, params, request }) => {
    await removePartyAddress(session, params.id, params.ruleId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'removePartyAddress (requireProjectAccess project:documents:write | project:edit)' } }
)
