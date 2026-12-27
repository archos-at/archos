import { apiRoute, parseQuery } from '@/lib/api/handler'
import { listSheets } from '@/lib/sheets/service'
import { sheetListQuerySchema } from '@/lib/sheets/sheet-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => listSheets(session, params.id, parseQuery(request, sheetListQuerySchema)),
  { authz: { enforcedBy: 'listSheets (requireProjectAccess project:view)' } }
)
