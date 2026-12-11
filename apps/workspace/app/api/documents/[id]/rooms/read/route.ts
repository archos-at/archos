import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { readRooms } from '@/lib/document-rooms/service'
import { readRoomsRequestSchema } from '@/lib/document-rooms/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    readRooms(session, params.id, await parseJsonBody(request, readRoomsRequestSchema)),
  { authz: { enforcedBy: 'readRooms -> drawing-measure entitlement, getAccessibleDocument (read)' } }
)
