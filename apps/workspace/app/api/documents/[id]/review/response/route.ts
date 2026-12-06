import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { respondToReview } from '@/lib/drawing-reviews/service'
import { reviewResponseRequestSchema } from '@/lib/drawing-reviews/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => respondToReview(session, params.id, await parseJsonBody(request, reviewResponseRequestSchema)),
  { authz: { enforcedBy: 'respondToReview -> getAccessibleDocument (read) and the round names the reader as responding' } }
)
