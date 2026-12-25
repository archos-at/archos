import { apiRoute, parseQuery } from '@/lib/api/handler'
import { getDirectoryIcon } from '@/lib/connectors/directory/service'
import { iconResponse } from '@/lib/connectors/icon-response'
import { directoryIconQuery } from '@/lib/connectors/wire'

export const GET = apiRoute(
  async ({ session, request }) => iconResponse(request, await getDirectoryIcon(session, parseQuery(request, directoryIconQuery).id)),
  { authz: { enforcedBy: 'getDirectoryIcon (the feature flag; the public picture of a service the directory lists)' } },
)
