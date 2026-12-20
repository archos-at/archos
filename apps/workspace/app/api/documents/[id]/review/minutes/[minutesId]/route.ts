import { apiRoute, parseQuery } from '@/lib/api/handler'
import { readMinutes } from '@/lib/review-meetings/service'
import { minutesCopyQuerySchema } from '@/lib/review-meetings/wire'

type Params = { id: string; minutesId: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => readMinutes(session, params.id, params.minutesId, parseQuery(request, minutesCopyQuerySchema).copy),
  { authz: { enforcedBy: 'readMinutes -> getAccessibleDocument (read); the external copy leaves out everything office only' } }
)
