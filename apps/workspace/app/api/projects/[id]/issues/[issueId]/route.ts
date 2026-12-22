import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { changeProjectIssue, readProjectIssue } from '@/lib/project-issues/service'
import { updateProjectIssueSchema } from '@/lib/project-issues/wire'

type Params = { id: string; issueId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readProjectIssue(session, params.id, params.issueId), {
  authz: { enforcedBy: 'readProjectIssue (requireProjectAccess project:view)' },
})

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) =>
    changeProjectIssue(session, params.id, params.issueId, await parseJsonBody(request, updateProjectIssueSchema)),
  { authz: { enforcedBy: 'changeProjectIssue (requireProjectAccess project:documents:write)' } }
)
