import { apiRoute, parseQuery } from '@/lib/api/handler'
import { listViewpoints, readViewpoint } from '@/lib/annotations/viewpoint-service'
import { viewpointQuerySchema } from '@/lib/annotations/viewpoint-wire'

type Params = { id: string; annotationId: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => {
    const query = parseQuery(request, viewpointQuerySchema)
    return query.all ? listViewpoints(session, params.id, params.annotationId) : readViewpoint(session, params.id, params.annotationId, query.id)
  },
  { authz: { enforcedBy: 'readViewpoint / listViewpoints -> getAccessibleDocument (read)' } }
)
