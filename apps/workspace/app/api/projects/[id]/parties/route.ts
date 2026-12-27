import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectPartyCreateSchema } from '@/lib/project-parties/project-parties-wire'
import { addProjectParty, getProjectParties } from '@/lib/project-parties/service'

export const GET = apiRoute<{ id: string }>(async ({ session, params }) => getProjectParties(session, params.id), {
  authz: { enforcedBy: 'getProjectParties (requireProjectAccess project:view)' },
})

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => addProjectParty(session, params.id, await parseJsonBody(request, projectPartyCreateSchema), request),
  { status: 201, authz: { enforcedBy: 'addProjectParty (requireProjectAccess project:documents:write | project:edit)' } }
)
