import { apiRoute, parseQuery } from '@/lib/api/handler'
import { browseForLinking } from '@/lib/file-server/connection-service'
import { fileServerParams, foldersToLinkQuery } from '@/lib/file-server/wire'

export const GET = apiRoute<{ serverId: string }>(
  ({ session, params, request }) => browseForLinking(session, fileServerParams.parse(params).serverId, parseQuery(request, foldersToLinkQuery).path, request.signal),
  { authz: { enforcedBy: 'browseForLinking (file-server flag + office administrator; names only projects they may open)' } }
)
