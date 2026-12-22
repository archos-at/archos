import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { replyToIssue } from '@/lib/project-issues/service'
import { createIssueReplySchema } from '@/lib/project-issues/wire'

type Params = { id: string; issueId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    replyToIssue(session, params.id, params.issueId, await parseJsonBody(request, createIssueReplySchema)),
  { authz: { enforcedBy: 'replyToIssue (requireProjectAccess project:documents:write)' }, status: 201 }
)
