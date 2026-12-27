import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { decideQuestion } from '@/lib/project-decisions/service'
import { decideQuestionSchema } from '@/lib/project-decisions/wire'

type Params = { id: string; decisionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => decideQuestion(session, params.id, params.decisionId, await parseJsonBody(request, decideQuestionSchema)),
  { authz: { enforcedBy: 'decideQuestion (requireProjectAccess project:documents:write)' } }
)
