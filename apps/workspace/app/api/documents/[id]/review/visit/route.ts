import { apiRoute } from '@/lib/api/handler'
import { visitReview } from '@/lib/drawing-reviews/service'

type Params = { id: string }

export const POST = apiRoute<Params>(async ({ session, params }) => visitReview(session, params.id), {
  authz: { enforcedBy: 'visitReview -> getAccessibleDocument (read)' },
})
