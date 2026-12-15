import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { forkDraftVersion, listDocumentVersionViews, toDocumentVersionView } from '@/lib/documents/lifecycle'
import { forkDraftRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => listDocumentVersionViews(session, params.id),
  { authz: { enforcedBy: 'listDocumentVersionViews -> getAccessibleDocument (project:view | org membership | conversation viewer)' } }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    await parseJsonBody(request, forkDraftRequestSchema)
    const birth = actingReaderIsAgent() ? { actingHuman: false, conversationId: actingTurn()?.conversationId ?? null } : {}
    const version = await forkDraftVersion(session, params.id, request, birth)
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  {
    authz: {
      enforcedBy:
        'forkDraftVersion -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit, AND project:documents:generate); an agent’s draft is stamped as made by it in the conversation of its turn',
    },
    status: 201,
  }
)
