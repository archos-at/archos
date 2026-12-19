import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { discardRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { ifMatch } = await parseJsonBody(request, discardRequestSchema)
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'discard', {
      ifMatch,
      request,
      ...(actingReaderIsAgent() ? { actingHuman: false, conversationId: actingTurn()?.conversationId ?? null } : {}),
    })
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  {
    authz: {
      enforcedBy:
        'transitionDocumentVersion(discard) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit); the agent only on a version it made, or a round it opened, in the conversation of its own turn',
    },
  }
)
