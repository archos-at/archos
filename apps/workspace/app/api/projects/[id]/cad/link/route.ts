import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { linkModel, unlinkModel } from '@/lib/cad/connection-service'
import { cadLinkSchema } from '@/lib/cad/wire'

type Params = { id: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => linkModel(session, params.id, (await parseJsonBody(request, cadLinkSchema)).projectKey),
  { authz: { enforcedBy: 'linkModel (cad-connector flag + project:view)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => unlinkModel(session, params.id, (await parseJsonBody(request, cadLinkSchema)).projectKey),
  { authz: { enforcedBy: 'unlinkModel (cad-connector flag + project:view)' } }
)
