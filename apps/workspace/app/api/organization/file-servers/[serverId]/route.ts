import { apiRoute, parseQuery } from '@/lib/api/handler'
import { disconnectFileServer, removeFileServer } from '@/lib/file-server/connection-service'
import { disconnectQuerySchema } from '@/lib/file-server/wire'

export const DELETE = apiRoute<{ serverId: string }>(
  ({ session, params, request }) => (parseQuery(request, disconnectQuerySchema).forgetFolders ? removeFileServer : disconnectFileServer)(session, params.serverId, request),
  { authz: { enforcedBy: 'disconnectFileServer and removeFileServer (office administrator)' } }
)
