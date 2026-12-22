import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { linkModel, unlinkModel } from '@/lib/cad/connection-service'
import { cadLinkSchema, cadModelLinkSchema } from '@/lib/cad/link-wire'

type Params = { id: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { projectKey, sameModelAs } = await parseJsonBody(request, cadModelLinkSchema)
    return linkModel(session, params.id, projectKey, sameModelAs)
  },
  { authz: { enforcedBy: 'linkModel (cad-connector flag + project:view)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => unlinkModel(session, params.id, (await parseJsonBody(request, cadLinkSchema)).projectKey),
  { authz: { enforcedBy: 'unlinkModel (cad-connector flag + project:view)' } }
)
