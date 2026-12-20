import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { lookupCallerOf, readProjectBrief } from '@/lib/cross-project/service'
import { crossProjectBriefRequestSchema } from '@/lib/cross-project/types'

export const POST = apiRoute(
  async ({ session, request }) =>
    readProjectBrief(await lookupCallerOf(session), await parseJsonBody(request, crossProjectBriefRequestSchema)),
  {
    authz: {
      enforcedBy:
        'readProjectBrief -> audienceReach (the conversation’s readers, when the agent asks in one) or personReach (listChatProjects); 404 outside it',
    },
  }
)
