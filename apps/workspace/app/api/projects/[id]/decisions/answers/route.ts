import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { answerDecisions } from '@/lib/project-decisions/service'
import { answerDecisionsSchema } from '@/lib/project-decisions/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => answerDecisions(session, params.id, await parseJsonBody(request, answerDecisionsSchema)),
  { authz: { enforcedBy: 'answerDecisions (requireProjectAccess project:view; the person asked or project:manage, never the agent)' } }
)
