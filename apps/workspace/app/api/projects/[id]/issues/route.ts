import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import { issuesOfChatQuerySchema } from '@/lib/project-issues/of-chat-wire'
import { handOverAnswer, listIssuesOfChat } from '@/lib/project-issues/service'
import { createProjectIssueSchema } from '@/lib/project-issues/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { conversationId, ...page } = parseQuery(request, issuesOfChatQuerySchema)
    const { rows: issues, nextCursor } = pageOfList(await listIssuesOfChat(session, params.id, conversationId), offsetPageOf(page))
    return { issues, nextCursor }
  },
  { authz: { enforcedBy: 'listIssuesOfChat (requireProjectAccess project:view; requireResourceAccess viewer on the conversation)' } }
)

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
