import { apiRoute } from '@/lib/api/handler'
import { readMeetingProposal } from '@/lib/review-meetings/service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readMeetingProposal(session, params.id), {
  authz: { enforcedBy: 'readMeetingProposal -> requireWritableDocument (project:documents:write), each sheet by getAccessibleDocument (read)' },
})
