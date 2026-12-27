import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { cutStoppedAnswerSchema } from '@/lib/conversations/conversation-wire'
import { cutStoppedAnswer } from '@/lib/conversations/service'

type Params = { id: string; messageId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, cutStoppedAnswerSchema)
    return cutStoppedAnswer(session, params.id, params.messageId, body)
  },
  { authz: { enforcedBy: 'cutStoppedAnswer (requireResourceAccess, asker of the turn)' } }
)
