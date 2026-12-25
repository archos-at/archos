import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectPartyUpdateSchema } from '@/lib/project-parties/project-parties-wire'
import { changeProjectParty, removeProjectParty } from '@/lib/project-parties/service'

type Params = { id: string; partyId: string }

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) =>
    changeProjectParty(session, params.id, params.partyId, await parseJsonBody(request, projectPartyUpdateSchema), request),
  { authz: { enforcedBy: 'changeProjectParty (requireProjectAccess project:documents:write | project:edit)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    await removeProjectParty(session, params.id, params.partyId, request)
    return null
  },
  { status: 204, authz: { enforcedBy: 'removeProjectParty (requireProjectAccess project:documents:write | project:edit)' } }
)
