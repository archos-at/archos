import { clientOf } from '@/lib/api/client-address'
import { publicApiRoute } from '@/lib/api/handler'
import { invitationOf } from '@/lib/file-server/program-service'
import { FILE_SERVER_CONNECT_CLIENT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const GET = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(FILE_SERVER_CONNECT_CLIENT_LIMIT, clientOf(request))
    return invitationOf(request)
  },
  { why: 'whoever looks after the server often has no account: the single-use code of the link is the credential, and it answers only whose it is and what to install' }
)
