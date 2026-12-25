import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { readDecision } from '@/lib/project-decisions/reading'
import { correctDecision } from '@/lib/project-decisions/service'
import { correctDecisionSchema } from '@/lib/project-decisions/wire'

type Params = { id: string; decisionId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readDecision(session, params.id, params.decisionId), {
  authz: { enforcedBy: 'readDecision (requireProjectAccess project:view; internal decisions by reader in the query)' },
})

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => correctDecision(session, params.id, params.decisionId, await parseJsonBody(request, correctDecisionSchema)),
  { authz: { enforcedBy: 'correctDecision (requireProjectAccess project:documents:write; its author, the person asked or who confirmed it)' } }
)
