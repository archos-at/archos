import { apiRoute } from '@/lib/api/handler'
import { personalShelf } from '@/lib/documents/shelf'
import { purgeFolderFromBinNow } from '@/lib/projects/folder-bin'

type Params = { folderId: string }

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    const result = await purgeFolderFromBinNow(session, { shelf: personalShelf(session.userId), folderId: params.folderId }, request)
    return { status: result.status, counts: result.counts }
  },
  { authz: { enforcedBy: 'purgeFolderFromBinNow -> requireShelfWrite (the caller’s own shelf through the personal shelf door; refused under a legal hold)' } }
)
