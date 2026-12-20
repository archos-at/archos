import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { sendDone } from '@/lib/drawing-reviews/service'
import { sendDoneRequestSchema } from '@/lib/drawing-reviews/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => sendDone(session, params.id, await parseJsonBody(request, sendDoneRequestSchema)),
  { authz: { enforcedBy: 'sendDone -> getAccessibleDocument (project:documents:write)' } }
)
