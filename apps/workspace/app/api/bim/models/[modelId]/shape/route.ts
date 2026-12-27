import { apiRoute, parseQuery } from '@/lib/api/handler'
import { modelShapeQuerySchema } from '@/lib/bim/model-shape-wire'
import { getModelShapePart } from '@/lib/bim/model-service'

type Params = { modelId: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { part = 1 } = parseQuery(request, modelShapeQuerySchema)
    const bytes = await getModelShapePart(session, params.modelId, part)
    return new Response(bytes as BodyInit, {
      headers: { 'Content-Type': 'application/gzip', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
    })
  },
  {
    authz: {
      enforcedBy: 'getModelShapePart -> getAccessibleModel (ifc-models flag + requireProjectAccess project:view, or org membership for Archiv models)',
    },
  },
)
