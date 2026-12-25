import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { moveDocumentToBin } from '@/lib/projects/document-bin'
import { binDocumentRequestSchema } from '@/lib/projects/document-bin-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const isSaying = (await request.clone().text()).trim() !== ''
    return moveDocumentToBin(session, params.id, request, isSaying ? await parseJsonBody(request, binDocumentRequestSchema) : {})
  },
  {
    authz: {
      enforcedBy:
        'moveDocumentToBin -> binPolicyOf(shelf).assertMayBinDocument (requireFolderWrite on a project | org:office_shelf:manage, or any member for a page | the owner through the personal shelf door)',
    },
  }
)
