import { apiRoute } from '@/lib/api/handler'
import { revokeGuestLink } from '@/lib/guest-review/office-service'

type Params = { id: string; linkId: string }

export const DELETE = apiRoute<Params>(async ({ session, params }) => revokeGuestLink(session, params.id, params.linkId), {
  authz: { enforcedBy: 'revokeGuestLink -> requireWritableDocument (project:documents:write), the link bound to this document' },
})
