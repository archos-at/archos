import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { noteChanges } from '@/lib/drawing-reviews/service'
import { noteChangesRequestSchema } from '@/lib/drawing-reviews/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => noteChanges(session, params.id, await parseJsonBody(request, noteChangesRequestSchema)),
  { authz: { enforcedBy: 'noteChanges -> getAccessibleDocument (read)' } }
)
