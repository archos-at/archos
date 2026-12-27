import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { lookupCallerOf, searchAcrossProjects } from '@/lib/cross-project/service'
import { crossProjectSearchRequestSchema } from '@/lib/cross-project/types'

export const POST = apiRoute(
  async ({ session, request }) =>
    searchAcrossProjects(await lookupCallerOf(session), await parseJsonBody(request, crossProjectSearchRequestSchema)),
  {
    authz: {
      enforcedBy:
        'searchAcrossProjects -> audienceReach (the conversation’s readers, when the agent asks in one) or personReach (listChatProjects), planProjectSearch (project:view and folder clearance per project)',
    },
  }
)
