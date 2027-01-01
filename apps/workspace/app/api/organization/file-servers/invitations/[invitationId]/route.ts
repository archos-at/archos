import { apiRoute } from '@/lib/api/handler'
import { withdrawInvitation } from '@/lib/file-server/connection-service'

export const DELETE = apiRoute<{ invitationId: string }>(({ session, params, request }) => withdrawInvitation(session, params.invitationId, request), {
  authz: { enforcedBy: 'withdrawInvitation (office administrator)' },
})
