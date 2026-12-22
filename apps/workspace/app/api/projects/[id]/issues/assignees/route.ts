import { apiRoute } from '@/lib/api/handler'
import { listIssueAssignees } from '@/lib/project-issues/service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => ({ people: await listIssueAssignees(session, params.id) }), {
  authz: { enforcedBy: 'listIssueAssignees (requireProjectAccess project:documents:write)' },
})
