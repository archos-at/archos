import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { PERSON } from '@/lib/annotations/annotation-access'
import { keepDetectedRooms } from '@/lib/drawing-tape/kept-rooms'
import { keepRoomsRequestSchema } from '@/lib/drawing-tape/wire'

type Params = { id: string }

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
