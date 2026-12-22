import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { handOverAnswer } from '@/lib/project-issues/service'
import { createProjectIssueSchema } from '@/lib/project-issues/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => handOverAnswer(session, params.id, await parseJsonBody(request, createProjectIssueSchema)),
  {
    authz: {
      enforcedBy:
        'handOverAnswer (requireProjectAccess project:documents:write; requireResourceAccess collaborator on the conversation; assertMayWidenConversation)',
    },
    status: 201,
  }
)
