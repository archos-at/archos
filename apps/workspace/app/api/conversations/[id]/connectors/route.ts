import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { connectorsInChat, switchConnectorInChat } from '@/lib/connectors/chat-use'
import { connectorChatSwitchSchema } from '@/lib/connectors/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(({ session, params }) => connectorsInChat(session, params.id), {
  authz: { enforcedBy: 'connectorsInChat (requireResourceAccess viewer on the conversation; only the person’s own connectors)' },
})

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => switchConnectorInChat(session, params.id, await parseJsonBody(request, connectorChatSwitchSchema)),
  { authz: { enforcedBy: 'switchConnectorInChat (requireResourceAccess viewer on the conversation; only the person’s own switch)' } },
)
