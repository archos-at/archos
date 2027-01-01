import { clientOf } from '@/lib/api/client-address'
import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { connect, leave, requireServer, whoseCode } from '@/lib/file-server/program-service'
import { connectRequestSchema, fromProgram } from '@/lib/file-server/wire'
import { FILE_SERVER_CONNECT_CLIENT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

const CODE_IS_THE_CREDENTIAL = 'a program has no session: the single-use code an administrator of the office made, for an hour or as a link for a week, is its credential'

export const GET = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(FILE_SERVER_CONNECT_CLIENT_LIMIT, clientOf(request))
    return whoseCode(request)
  },
  { why: CODE_IS_THE_CREDENTIAL }
)

export const POST = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(FILE_SERVER_CONNECT_CLIENT_LIMIT, clientOf(request))
    return connect(await parseJsonBody(request, fromProgram(connectRequestSchema)), request)
  },
  { why: CODE_IS_THE_CREDENTIAL }
)

export const DELETE = publicApiRoute(
  async ({ request }) => {
    await leave(await requireServer(request), request)
  },
  { why: 'a program has no session: requireServer checks its token, and it can only sign itself off' }
)
