import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { setAsideFinding, undoSetAside } from '@/lib/annotations/set-aside'
import { setAsideRequestSchema } from '@/lib/annotations/set-aside-wire'

type Params = { id: string; annotationId: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    setAsideFinding(session, params.id, params.annotationId, await parseJsonBody(request, setAsideRequestSchema), {
      kind: 'person',
      peerId: roomPeerOf(request),
    }),
  { authz: { enforcedBy: 'setAsideFinding -> getAccessibleDocument (project:documents:write)' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, request, params }) =>
    undoSetAside(session, params.id, params.annotationId, { kind: 'person', peerId: roomPeerOf(request) }),
  { authz: { enforcedBy: 'undoSetAside -> getAccessibleDocument (project:documents:write)' } }
)
