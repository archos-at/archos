import { apiRoute } from '@/lib/api/handler'
import { disconnectFileServer } from '@/lib/file-server/connection-service'
import { fileServerParams } from '@/lib/file-server/wire'

export const DELETE = apiRoute<{ serverId: string }>(({ session, params, request }) => disconnectFileServer(session, fileServerParams.parse(params).serverId, request), {
  authz: { enforcedBy: 'disconnectFileServer (office administrator)' },
})
