import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { discardRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { ifMatch } = await parseJsonBody(request, discardRequestSchema)
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'discard', { ifMatch, request })
    return { version: toDocumentVersionView(version) }
  },
  { authz: { enforcedBy: 'transitionDocumentVersion(discard) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit)' } }
)
