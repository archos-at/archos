import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { importLinkedFiles } from '@/lib/documents/link-import'
import { linkImportRequestSchema } from '@/lib/documents/link-import-wire'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { projectShelf } from '@/lib/documents/shelf'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, linkImportRequestSchema)
    await requireShelfWrite(session, projectShelf(params.id))
    return importLinkedFiles(session, params.id, body, request)
  },
  {
    authz: {
      enforcedBy: 'requireShelfWrite before anything is fetched, then uploadDocument for each file (requireProjectAccess project:documents:write, folder access)',
    },
    limits: { rule: DOCUMENT_UPLOAD_LIMIT },
  }
)
