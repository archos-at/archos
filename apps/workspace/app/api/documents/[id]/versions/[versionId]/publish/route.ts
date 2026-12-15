import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { fileDraftRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { ifMatch, overNewer, overOlder } = await parseJsonBody(request, fileDraftRequestSchema)
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'file', {
      ifMatch,
      overNewer,
      overOlder,
      request,
    })
    return { version: toDocumentVersionView(version) }
  },
  { authz: { enforcedBy: 'transitionDocumentVersion(file) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit, AND project:documents:generate)' } }
)
