import { ForbiddenError } from '@/lib/api/errors'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { fileDraftRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    if (actingReaderIsAgent()) {
      throw new ForbiddenError('Filing a draft here is a person’s gesture; the agent files with file_draft when the person asks', {
        op: 'file',
      })
    }
    const { ifMatch, overNewer, overOlder } = await parseJsonBody(request, fileDraftRequestSchema)
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'file', {
      ifMatch,
      overNewer,
      overOlder,
      request,
    })
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  { authz: { enforcedBy: 'transitionDocumentVersion(file) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit, AND project:documents:generate); a person only, never the agent' } }
)
