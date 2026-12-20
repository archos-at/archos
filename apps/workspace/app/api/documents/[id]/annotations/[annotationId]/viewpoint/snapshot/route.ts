import { apiRoute, parseFormData, parseQuery } from '@/lib/api/handler'
import { addViewpointSnapshot, viewpointSnapshotResponse } from '@/lib/annotations/viewpoint-service'
import { viewpointSnapshotQuerySchema } from '@/lib/annotations/viewpoint-wire'

type Params = { id: string; annotationId: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) =>
    viewpointSnapshotResponse(session, params.id, params.annotationId, parseQuery(request, viewpointSnapshotQuerySchema).id),
  { authz: { enforcedBy: 'viewpointSnapshotResponse -> getAccessibleDocument (read)' } }
)

export const PUT = apiRoute<Params>(
  async ({ session, request, params }) => addViewpointSnapshot(session, params.id, params.annotationId, await parseFormData(request)),
  { authz: { enforcedBy: 'addViewpointSnapshot -> requireWritableDocument (project:documents:write), who set the view' } }
)
