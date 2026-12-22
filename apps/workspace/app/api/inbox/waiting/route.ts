import { apiRoute } from '@/lib/api/handler'
import { listWaitingOn } from '@/lib/inbox/inbox-waiting'

export const GET = apiRoute(async ({ session }) => listWaitingOn(session), {
  authz: { enforcedBy: 'listWaitingOn (rows are keyed to what session.userId asked, and re-authorized per target)' },
})
