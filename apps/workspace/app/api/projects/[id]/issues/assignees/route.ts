import { apiRoute, parseQuery } from '@/lib/api/handler'
import { offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import { issueAssigneesQuerySchema } from '@/lib/project-issues/assignees-wire'
import { listIssueAssignees } from '@/lib/project-issues/service'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const page = offsetPageOf(parseQuery(request, issueAssigneesQuerySchema))
    const { rows: people, nextCursor } = pageOfList(await listIssueAssignees(session, params.id), page)
    return { people, nextCursor }
  },
  { authz: { enforcedBy: 'listIssueAssignees (requireProjectAccess project:documents:write)' } }
)
