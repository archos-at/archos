import { apiRoute } from '@/lib/api/handler'
import { copiesOfServer } from '@/lib/file-server/connection-service'

export const GET = apiRoute<{ serverId: string }>(
  ({ session, params }) => copiesOfServer(session, params.serverId),
  { authz: { enforcedBy: 'copiesOfServer (file-server flag + office administrator; names only documents they find themselves)' } }
)
