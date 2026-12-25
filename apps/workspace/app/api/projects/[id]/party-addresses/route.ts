import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { partyAddressCreateSchema } from '@/lib/project-parties/project-parties-wire'
import { addPartyAddress } from '@/lib/project-parties/service'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => addPartyAddress(session, params.id, await parseJsonBody(request, partyAddressCreateSchema), request),
  { status: 201, authz: { enforcedBy: 'addPartyAddress (requireProjectAccess project:documents:write | project:edit)' } }
)
