import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { recordItem } from '@/lib/review-meetings/service'
import { recordItemRequestSchema } from '@/lib/review-meetings/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => recordItem(session, params.id, await parseJsonBody(request, recordItemRequestSchema)),
  { authz: { enforcedBy: 'recordItem -> requireWritableDocument (project:documents:write), then updateAnnotation for assignee, due and status' } }
)
