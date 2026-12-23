import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { placePageRequestSchema } from '@/lib/pages/page-wire'
import { placePage } from '@/lib/pages/service'

type Params = { id: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => ({ page: await placePage(session, params.id, await parseJsonBody(request, placePageRequestSchema)) }),
  { authz: { enforcedBy: 'placePage -> requirePageToWrite (getAccessibleDocument write + requireTransitionPermission); the page it goes into: getAccessibleDocument read, same shelf' } }
)
