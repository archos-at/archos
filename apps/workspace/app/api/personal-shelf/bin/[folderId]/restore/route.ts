import { apiRoute } from '@/lib/api/handler'
import { personalShelf } from '@/lib/documents/shelf'
import { restoreFolderFromBin } from '@/lib/projects/folder-bin'

type Params = { folderId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    restoreFolderFromBin(session, { shelf: personalShelf(session.userId), folderId: params.folderId }, request),
  { authz: { enforcedBy: 'restoreFolderFromBin -> requireShelfRead (the caller’s own shelf through the personal shelf door)' } }
)
