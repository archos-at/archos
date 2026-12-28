import { clientOf } from '@/lib/api/client-address'
import { ApiError } from '@/lib/api/errors'
import { parseFormData, publicApiRoute } from '@/lib/api/handler'
import { downloadWithCode } from '@/lib/file-server/program-service'
import { FILE_SERVER_CONNECT_CLIENT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import { CONNECT_SERVER_PATH } from '@/shared/navigation/connect-server-href'

/** A form of the page posts here, so whatever goes wrong leads back to it. The browser carries the fragment with the code along. */
const backToThePage = (): Response => new Response(null, { status: 303, headers: { Location: `${CONNECT_SERVER_PATH}?download=failed`, 'Cache-Control': 'no-store' } })

export const POST = publicApiRoute<{ system: string }>(
  async ({ request, params }) => {
    try {
      await enforceLimit(FILE_SERVER_CONNECT_CLIENT_LIMIT, clientOf(request))
      return await downloadWithCode(String((await parseFormData(request)).get('code') ?? ''), params.system, request.signal)
    } catch (error) {
      if (!(error instanceof ApiError)) console.error('[file-server] the program could not be handed out by a link:', error)
      return backToThePage()
    }
  },
  { why: 'whoever looks after the server often has no account: the single-use code of the link is the credential, and the program it gets is the published one' }
)
