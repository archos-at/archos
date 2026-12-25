import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { updateMessageSchema } from '@/lib/conversations/conversation-wire'
import { updateMessageDetail } from '@/lib/conversations/service'

type Params = { id: string; messageId: string }

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, updateMessageSchema)
    return updateMessageDetail(session, params.id, params.messageId, {
      cardInteractions: body.cardInteractions,
      provenance: body.provenance,
      promptState: body.promptState,
      stages: body.stages,
    })
  },
  { authz: { enforcedBy: 'updateMessageDetail (requireResourceAccess)' } }
)
