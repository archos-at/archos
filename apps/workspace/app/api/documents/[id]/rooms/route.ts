import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { PERSON } from '@/lib/annotations/annotation-access'
import { listRooms } from '@/lib/document-rooms/service'
import { listRoomsQuerySchema } from '@/lib/document-rooms/wire'
import { keepDetectedRooms } from '@/lib/drawing-tape/kept-rooms'
import { keepRoomsRequestSchema } from '@/lib/drawing-tape/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => listRooms(session, params.id, parseQuery(request, listRoomsQuerySchema)),
  { authz: { enforcedBy: 'listRooms -> drawing-measure entitlement, getAccessibleDocument (read)' } }
)

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    keepDetectedRooms(session, params.id, await parseJsonBody(request, keepRoomsRequestSchema), {
      ...PERSON,
      peerId: roomPeerOf(request),
    }),
  {
    authz: {
      enforcedBy: 'keepDetectedRooms -> drawing-measure entitlement, requireWritableDocument (project:documents:write)',
    },
    status: 201,
  }
)
