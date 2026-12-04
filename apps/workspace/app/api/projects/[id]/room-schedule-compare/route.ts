import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { compareRoomSchedule } from '@/lib/documents/room-schedule-compare-service'
import { roomScheduleCompareBodySchema } from '@/lib/documents/room-schedule-compare-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    compareRoomSchedule(session, params.id, await parseJsonBody(request, roomScheduleCompareBodySchema)),
  {
    authz: {
      enforcedBy:
        'compareRoomSchedule -> getAccessibleDocument per file (read: project:view / org Archiv member, folder visibility), hasPassedScreening, same project, same collection, restricted folder refused',
    },
  }
)
