import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { changeMeeting, readDocumentMeeting, startMeeting } from '@/lib/review-meetings/service'
import { changeMeetingRequestSchema, startMeetingRequestSchema } from '@/lib/review-meetings/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readDocumentMeeting(session, params.id), {
  authz: { enforcedBy: 'readDocumentMeeting -> getAccessibleDocument (read)' },
})

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => startMeeting(session, params.id, await parseJsonBody(request, startMeetingRequestSchema)),
  { authz: { enforcedBy: 'startMeeting -> requireWritableDocument (project:documents:write)' }, status: 201 }
)

export const PATCH = apiRoute<Params>(
  async ({ session, request, params }) => changeMeeting(session, params.id, await parseJsonBody(request, changeMeetingRequestSchema)),
  { authz: { enforcedBy: 'changeMeeting -> requireWritableDocument (project:documents:write)' } }
)
