import { apiRoute, parseQuery } from '@/lib/api/handler'
import { searchDirectory } from '@/lib/connectors/directory/service'
import { connectorDirectoryQuery } from '@/lib/connectors/wire'

export const GET = apiRoute(({ session, request }) => searchDirectory(session, parseQuery(request, connectorDirectoryQuery)), {
  authz: { enforcedBy: 'searchDirectory (the feature flag; public services, and which of them the person has a connector for)' },
})
