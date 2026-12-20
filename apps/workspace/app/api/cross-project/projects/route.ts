import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { listLookupProjects, lookupCallerOf } from '@/lib/cross-project/service'
import { crossProjectListRequestSchema } from '@/lib/cross-project/types'

export const POST = apiRoute(
  async ({ session, request }) =>
    listLookupProjects(await lookupCallerOf(session), await parseJsonBody(request, crossProjectListRequestSchema)),
  {
    authz: {
      enforcedBy:
        'listLookupProjects -> audienceReach (the conversation’s readers, when the agent asks in one) or personReach (listChatProjects)',
    },
  }
)
