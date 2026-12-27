import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { inviteGuest, listGuestLinks } from '@/lib/guest-review/office-service'
import { guestLinkListQuerySchema, inviteGuestRequestSchema } from '@/lib/guest-review/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, request, params }) => listGuestLinks(session, params.id, parseQuery(request, guestLinkListQuerySchema)), {
  authz: { enforcedBy: 'listGuestLinks -> requireWritableDocument (project:documents:write): who may change the round sees its links' },
})

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    inviteGuest(session, params.id, await parseJsonBody(request, inviteGuestRequestSchema), new URL(request.url).origin),
  { authz: { enforcedBy: 'inviteGuest -> requireWritableDocument (project:documents:write)' }, status: 201 }
)
