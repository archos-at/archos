import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { remindWaitingOn } from '@/lib/inbox/inbox-waiting'
import { remindDecisionSchema } from '@/lib/project-decisions/wire'

export const POST = apiRoute<{ id: string }>(async ({ session, params, request }) => {
  const given = (await request.clone().text()).trim() ? await parseJsonBody(request, remindDecisionSchema) : {}
  return remindWaitingOn(session, params.id, given)
}, {
  authz: { enforcedBy: 'remindWaitingOn (only what session.userId asked and can still open)' },
})
