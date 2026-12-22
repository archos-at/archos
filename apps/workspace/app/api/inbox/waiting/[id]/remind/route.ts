import { apiRoute } from '@/lib/api/handler'
import { remindWaitingOn } from '@/lib/inbox/service'

export const POST = apiRoute<{ id: string }>(async ({ session, params }) => remindWaitingOn(session, params.id), {
  authz: { enforcedBy: 'remindWaitingOn (only what session.userId asked and can still open)' },
})
