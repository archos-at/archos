import { publicApiRoute } from '@/lib/api/handler'
import { acceptResult, requireServer } from '@/lib/file-server/program-service'
import { resultFrom } from '@/lib/file-server/result-body'
import { FILE_SERVER_PROGRAM_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute<{ callId: string }>(
  async ({ request, params }) => {
    const server = await requireServer(request)
    await enforceLimit(FILE_SERVER_PROGRAM_LIMIT, server.id)
    await acceptResult(server, params.callId, await resultFrom(request))
  },
  { why: 'a program has no session: requireServer checks its token, and it answers only a question it was given' }
)
