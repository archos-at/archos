import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { arrangePageRequestSchema } from '@/lib/pages/page-wire'
import { arrangePage } from '@/lib/pages/service'

type Params = { id: string }

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => ({ page: await arrangePage(session, params.id, await parseJsonBody(request, arrangePageRequestSchema)) }),
  { authz: { enforcedBy: 'arrangePage -> requirePageToWrite (getAccessibleDocument write + requireTransitionPermission); the page it goes into: getAccessibleDocument read, same shelf' } }
)
