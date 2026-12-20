import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { readMinutesDraft, saveMinutes } from '@/lib/review-meetings/service'
import { minutesCopyQuerySchema, saveMinutesRequestSchema } from '@/lib/review-meetings/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => readMinutesDraft(session, params.id, parseQuery(request, minutesCopyQuerySchema).copy),
  { authz: { enforcedBy: 'readMinutesDraft -> getAccessibleDocument (read); the external copy leaves out everything office only' } }
)

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => saveMinutes(session, params.id, await parseJsonBody(request, saveMinutesRequestSchema)),
  { authz: { enforcedBy: 'saveMinutes -> requireWritableDocument (project:documents:write)' }, status: 201 }
)
