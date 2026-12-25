import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { listDecisions } from '@/lib/project-decisions/reading'
import { recordDecision } from '@/lib/project-decisions/service'
import { listDecisionsQuerySchema, recordDecisionSchema } from '@/lib/project-decisions/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => listDecisions(session, params.id, parseQuery(request, listDecisionsQuerySchema)),
  { authz: { enforcedBy: 'listDecisions (requireProjectAccess project:view; internal decisions by reader in the query)' } }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => recordDecision(session, params.id, await parseJsonBody(request, recordDecisionSchema)),
  { authz: { enforcedBy: 'recordDecision (requireProjectAccess project:documents:write; getAccessibleDocument on its source)' }, status: 201 }
)
