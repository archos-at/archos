import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { withdrawRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    await parseJsonBody(request, withdrawRequestSchema)
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'withdraw', { request })
    return { version: toDocumentVersionView(version) }
  },
  { authz: { enforcedBy: 'transitionDocumentVersion(withdraw) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit)' } }
)
