import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { decidePageEditRequestSchema } from '@/lib/pages/page-wire'
import { decidePageEdit } from '@/lib/pages/service'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => ({
    saved: await decidePageEdit(session, params.id, await parseJsonBody(request, decidePageEditRequestSchema), request),
  }),
  {
    authz: {
      enforcedBy:
        'decidePageEdit -> requirePageToWrite (getAccessibleDocument write + requireTransitionPermission); refuses an agent, for whom a person decides',
    },
  }
)
