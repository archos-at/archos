import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { recheckAnnotations } from '@/lib/annotations/recheck'
import { annotationRecheckBodySchema } from '@/lib/annotations/recheck-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const { older } = await parseJsonBody(request, annotationRecheckBodySchema)
    return recheckAnnotations(session, params.id, older)
  },
  {
    authz: {
      enforcedBy:
        'recheckAnnotations -> loadRevisionPair (getAccessibleDocument x2 read, screened, same collection, no restricted folder), then listAnnotations (read) on the older',
    },
  },
)
