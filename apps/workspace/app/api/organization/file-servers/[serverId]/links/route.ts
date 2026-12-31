import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { linkFolders } from '@/lib/file-server/connection-service'
import { folderLinksSchema } from '@/lib/file-server/folder-links'

export const POST = apiRoute<{ serverId: string }>(
  async ({ session, params, request }) => linkFolders(session, params.serverId, (await parseJsonBody(request, folderLinksSchema)).links, request),
  { authz: { enforcedBy: 'linkFolders (file-server flag + office administrator; links only projects they may open)' } }
)
