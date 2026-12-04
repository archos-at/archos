import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { alignByPoints } from '@/lib/drawing-reviews/changes-service'
import { alignByPointsRequestSchema } from '@/lib/drawing-reviews/changes-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => alignByPoints(session, params.id, await parseJsonBody(request, alignByPointsRequestSchema)),
  { authz: { enforcedBy: 'alignByPoints -> requireWritableDocument (write)' }, status: 202 }
)
