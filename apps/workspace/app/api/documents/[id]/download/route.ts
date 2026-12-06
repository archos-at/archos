import { apiRoute, parseQuery } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { getDocumentDownload } from '@/lib/documents/document-delivery'
import { documentDownloadQuerySchema } from '@/lib/documents/document-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    await refuseLicensedFileForAgent(session, params.id)
    const { redirect, ...options } = parseQuery(request, documentDownloadQuerySchema)
    const download = await getDocumentDownload(session, params.id, options)
    return redirect ? Response.redirect(download.downloadUrl, 302) : download
  },
  { authz: { enforcedBy: 'getDocumentDownload -> getAccessibleDocument (project:view)' } }
)
