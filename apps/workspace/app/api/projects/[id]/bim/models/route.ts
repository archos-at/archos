import { apiRoute, parseQuery } from '@/lib/api/handler'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import { withFiledState } from '@/lib/bim/with-filed-state'
import { bimModelListQuerySchema, listedModels } from '@/lib/bim/model-list'
import { listAccessibleModels } from '@/lib/bim/model-service'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const query = parseQuery(request, bimModelListQuerySchema)
    const page = offsetPageOf(query)
    const fetched = await listAccessibleModels(session, params.id, { limit: page.limit + 1, offset: page.offset })
    const models = listedModels(fetched.slice(0, page.limit), query.detail)
    return { models: await withFiledState(session, params.id, models), nextCursor: nextOffsetCursor(page, fetched.length) }
  },
  {
    authz: {
      enforcedBy: 'listAccessibleModels (ifc-models flag + requireProjectAccess project:view)',
    },
  }
)
