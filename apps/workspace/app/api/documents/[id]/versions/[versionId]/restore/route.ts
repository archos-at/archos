import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView } from '@/lib/documents/lifecycle'
import { restoreRequestSchema } from '@/lib/documents/lifecycle-types'
import { restoreDocumentVersion } from '@/lib/documents/restore-version'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    await parseJsonBody(request, restoreRequestSchema)
    const version = await restoreDocumentVersion(session, params.id, params.versionId, request)
    return { version: toDocumentVersionView(version) }
  },
  {
    authz: { enforcedBy: 'restoreDocumentVersion -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit)' },
    status: 201,
  }
)
