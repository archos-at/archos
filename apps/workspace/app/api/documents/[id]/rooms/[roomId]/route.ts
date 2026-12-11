import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { updateRoom } from '@/lib/document-rooms/service'
import { updateRoomRequestSchema } from '@/lib/document-rooms/wire'

type Params = { id: string; roomId: string }

export const PATCH = apiRoute<Params>(
  async ({ session, request, params }) =>
    updateRoom(session, params.id, params.roomId, await parseJsonBody(request, updateRoomRequestSchema)),
  {
    authz: { enforcedBy: 'updateRoom -> drawing-measure entitlement, getAccessibleDocument (project:documents:write)' },
  }
)
