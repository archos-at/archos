import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { changeReview, readDocumentReview, startReview } from '@/lib/drawing-reviews/service'
import { startReviewRequestSchema, updateReviewRequestSchema } from '@/lib/drawing-reviews/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readDocumentReview(session, params.id), {
  authz: { enforcedBy: 'readDocumentReview -> getAccessibleDocument (read)' },
})

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => startReview(session, params.id, await parseJsonBody(request, startReviewRequestSchema)),
  { authz: { enforcedBy: 'startReview -> getAccessibleDocument (project:documents:write)' }, status: 201 }
)

export const PATCH = apiRoute<Params>(
  async ({ session, request, params }) => changeReview(session, params.id, await parseJsonBody(request, updateReviewRequestSchema)),
  { authz: { enforcedBy: 'changeReview -> getAccessibleDocument (project:documents:write)' } }
)
