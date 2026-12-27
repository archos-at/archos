import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { DECISION_SUGGESTION_LIMIT } from '@/lib/limits'
import { suggestForDecision } from '@/lib/project-decisions/suggestion'
import { suggestForDecisionSchema } from '@/lib/project-decisions/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => suggestForDecision(session, params.id, await parseJsonBody(request, suggestForDecisionSchema)),
  {
    authz: { enforcedBy: 'suggestForDecision (requireProjectAccess project:documents:write; only what everybody in the project reads)' },
    limits: { rule: DECISION_SUGGESTION_LIMIT },
  }
)
