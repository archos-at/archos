import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { decidePageEditRequestSchema } from '@/lib/pages/page-wire'
import { decidePageEdit } from '@/lib/pages/undo-agent-edit'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => ({
    saved: await decidePageEdit(session, params.id, await parseJsonBody(request, decidePageEditRequestSchema), request),
  }),
  {
    authz: {
      enforcedBy:
        'decidePageEdit -> requirePageToWrite (getAccessibleDocument write + requireTransitionPermission); refuses an agent, whose edits only a person takes back',
    },
  }
)
