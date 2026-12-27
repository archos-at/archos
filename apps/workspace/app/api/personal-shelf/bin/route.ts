import { apiRoute, parseQuery } from '@/lib/api/handler'
import { personalShelf } from '@/lib/documents/shelf'
import { listFolderBin } from '@/lib/projects/folder-bin'
import { binListQuerySchema } from '@/lib/projects/folder-bin-wire'

export const GET = apiRoute(
  async ({ session, request }) => listFolderBin(session, personalShelf(session.userId), parseQuery(request, binListQuerySchema)),
  { authz: { enforcedBy: 'listFolderBin -> requireShelfRead (the caller’s own shelf through the personal shelf door; rows owner-only by RLS)' } }
)
