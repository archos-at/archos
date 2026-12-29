import { apiRoute, parseOptionalJsonBody } from '@/lib/api/handler'
import { createConnectCode, listFileServers } from '@/lib/file-server/connection-service'
import { codeRequestSchema } from '@/lib/file-server/wire'

export const GET = apiRoute(({ session }) => listFileServers(session), {
  authz: { enforcedBy: 'listFileServers (file-server flag + office administrator; links only of projects they may open)' },
})

export const POST = apiRoute(async ({ session, request }) => createConnectCode(session, await parseOptionalJsonBody(request, codeRequestSchema), request), {
  status: 201,
  authz: { enforcedBy: 'createConnectCode (file-server flag + office administrator)' },
})
