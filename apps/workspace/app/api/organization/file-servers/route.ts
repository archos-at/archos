import { apiRoute } from '@/lib/api/handler'
import { createConnectCode, listFileServers } from '@/lib/file-server/connection-service'

export const GET = apiRoute(({ session }) => listFileServers(session), {
  authz: { enforcedBy: 'listFileServers (file-server flag + office administrator; links only of projects they may open)' },
})

export const POST = apiRoute(({ session }) => createConnectCode(session), {
  status: 201,
  authz: { enforcedBy: 'createConnectCode (file-server flag + office administrator)' },
})
