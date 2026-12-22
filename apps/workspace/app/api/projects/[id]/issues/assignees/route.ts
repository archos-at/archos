import { apiRoute, parseQuery } from '@/lib/api/handler'
import { offsetPageOf } from '@/lib/api/offset-page'
import { issueAssigneesQuerySchema } from '@/lib/project-issues/wire'
import { listIssueAssignees } from '@/lib/project-issues/service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params, request }) =>
  listIssueAssignees(session, params.id, offsetPageOf(parseQuery(request, issueAssigneesQuerySchema))), {
  authz: { enforcedBy: 'listIssueAssignees (requireProjectAccess project:documents:write)' },
})
