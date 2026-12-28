import { publicApiRoute } from '@/lib/api/handler'
import { acceptFile, handOutFile, indexOf, requireServer } from '@/lib/file-server/program-service'
import { FILE_SERVER_PROGRAM_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

type Params = { callId: string; index: string }

async function admitted(request: Request) {
  const server = await requireServer(request)
  await enforceLimit(FILE_SERVER_PROGRAM_LIMIT, server.id)
  return server
}

export const PUT = publicApiRoute<Params>(
  async ({ request, params }) => {
    await acceptFile(await admitted(request), params.callId, indexOf(params.index), request)
  },
  { why: 'a program has no session: requireServer checks its token, and it sends only a file it was asked for' }
)

export const GET = publicApiRoute<Params>(async ({ request, params }) => handOutFile(await admitted(request), params.callId, indexOf(params.index)), {
  why: 'a program has no session: requireServer checks its token, and it fetches only the document a member is saving to it',
})
