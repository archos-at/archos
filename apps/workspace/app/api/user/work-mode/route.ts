import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { chooseWorkMode, workModeView } from '@/lib/autonomy/service'
import { workModeQuerySchema, workModeRequestSchema } from '@/lib/autonomy/wire'

const OWN = 'the caller’s own switch: keyed by session.organizationId and session.userId in the query and by row-level security'

export const GET = apiRoute(
  async ({ session, request }) => workModeView(session, parseQuery(request, workModeQuerySchema).conversationId),
  { authz: { sessionOnly: true, why: OWN } }
)

export const PUT = apiRoute(
  async ({ session, request }) => chooseWorkMode(session, (await parseJsonBody(request, workModeRequestSchema)).mode, request),
  { authz: { sessionOnly: true, why: OWN } }
)
