import { apiRoute } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { refuseUnframedView } from '@/lib/html-views/respond'
import { viewDocumentHtml } from '@/lib/documents/document-html-view'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    refuseUnframedView(request)
    await refuseLicensedFileForAgent(session, params.id)
    return viewDocumentHtml(session, params.id)
  },
  { authz: { enforcedBy: 'viewDocumentHtml -> getAccessibleDocument (project:view; held uploads stay with their uploader)' } }
)
