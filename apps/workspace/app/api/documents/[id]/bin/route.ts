import { apiRoute } from '@/lib/api/handler'
import { moveDocumentToBin } from '@/lib/projects/document-bin'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => moveDocumentToBin(session, params.id, request),
  {
    authz: {
      enforcedBy:
        'moveDocumentToBin -> binPolicyOf(shelf).assertMayBinDocument (requireFolderWrite on a project | org:office_shelf:manage, or any member for a page | the owner through the personal shelf door)',
    },
  }
)
