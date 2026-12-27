import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { callConnectorTool } from '@/lib/connectors/calls'
import { connectorCallSchema } from '@/lib/connectors/wire'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => callConnectorTool(session, params.id, await parseJsonBody(request, connectorCallSchema), request),
  { authz: { enforcedBy: 'callConnectorTool (only from a chat the person alone reads, or a card they said yes to; their setting for the tool)' } },
)
