import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { requireServer, sync } from '@/lib/file-server/program-service'
import { fromProgram, syncRequestSchema } from '@/lib/file-server/wire'
import { FILE_SERVER_PROGRAM_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    const server = await requireServer(request)
    await enforceLimit(FILE_SERVER_PROGRAM_LIMIT, server.id)
    return sync(server, await parseJsonBody(request, fromProgram(syncRequestSchema)), request.signal)
  },
  { why: 'a program has no session: requireServer checks its token, and it is given only questions to its own server' }
)
