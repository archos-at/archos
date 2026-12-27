import { apiRoute, parseQuery } from '@/lib/api/handler'
import { findConnectorTools } from '@/lib/connectors/calls'
import { connectorFindQuery } from '@/lib/connectors/wire'

export const GET = apiRoute(({ session, request }) => findConnectorTools(session, parseQuery(request, connectorFindQuery)), {
  authz: { enforcedBy: 'findConnectorTools (only from a chat the person alone reads; only tools they did not block)' },
})
