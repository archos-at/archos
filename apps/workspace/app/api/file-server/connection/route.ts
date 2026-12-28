import { clientOf } from '@/lib/api/client-address'
import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { connect, leave, requireServer } from '@/lib/file-server/program-service'
import { connectRequestSchema, fromProgram } from '@/lib/file-server/wire'
import { FILE_SERVER_CONNECT_CLIENT_LIMIT, FILE_SERVER_CONNECT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(FILE_SERVER_CONNECT_CLIENT_LIMIT, clientOf(request))
    await enforceLimit(FILE_SERVER_CONNECT_LIMIT, 'deployment')
    return connect(await parseJsonBody(request, fromProgram(connectRequestSchema)), request)
  },
  { why: 'a program has no session: the single-use code an administrator of the office made an hour ago at most is its credential' }
)

export const DELETE = publicApiRoute(
  async ({ request }) => {
    await leave(await requireServer(request), request)
  },
  { why: 'a program has no session: requireServer checks its token, and it can only sign itself off' }
)
